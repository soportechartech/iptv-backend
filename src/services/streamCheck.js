// Verificador liviano de streams (canales en vivo, películas y series) antes de cargarlos al catálogo.
import { config } from '../config.js';
import { HttpError } from '../errors.js';

const USER_AGENT = 'AstralTV-Android/1.0 (Linux; Android 13; ExoPlayer)';

function isBlockedHost(hostname) {
  if (config.allowPrivateStreamCheck) return false;
  const h = String(hostname ?? '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1' || h === '0.0.0.0') return true;
  if (/^127\./.test(h) || /^169\.254\./.test(h) || /^fe80:/i.test(h)) return true;
  return false;
}

function isM3u8Path(rawUrl) {
  try {
    const p = new URL(rawUrl).pathname.toLowerCase();
    return p.endsWith('.m3u8') || p.endsWith('.m3u');
  } catch {
    return /\.m3u8?(\?|$)/i.test(String(rawUrl ?? ''));
  }
}

async function readFirstChunk(res, maxBytes = 2048) {
  if (!res.body || typeof res.body.getReader !== 'function') return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      total += value.byteLength;
      // Con el primer bloque alcanza para confirmar que el stream emite datos (evita colgarse en .ts en vivo)
      if (total >= 256) break;
    }
  } catch {
    // Algunos servidores cierran el socket al cortar el Range; si ya leímos bytes, sirve igual
  } finally {
    reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;
  for (const c of chunks) {
    const len = Math.min(c.byteLength, out.length - offset);
    if (len <= 0) break;
    out.set(c.subarray(0, len), offset);
    offset += len;
  }
  return out;
}

async function probeOnce(url, { timeoutMs, useRange }) {
  const headers = {
    'user-agent': USER_AGENT,
    accept: '*/*',
    ...(useRange ? { range: 'bytes=0-2047' } : {}),
  };
  const res = await fetch(url, {
    method: 'GET',
    redirect: 'follow',
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const status = res.status;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const contentLength = res.headers.get('content-length');
  const finalUrl = res.url || url;

  if (status < 200 || status >= 300) {
    res.body?.cancel?.().catch(() => {});
    return { status, contentType, contentLength, finalUrl, bytes: new Uint8Array(0) };
  }
  const bytes = await readFirstChunk(res, 2048);
  return { status, contentType, contentLength, finalUrl, bytes };
}

function statusReason(status) {
  if (status === 404) return 'No encontrado (HTTP 404)';
  if (status === 403) return 'Acceso denegado (HTTP 403)';
  if (status === 401) return 'Requiere autenticación (HTTP 401)';
  if (status === 410) return 'Enlace vencido (HTTP 410)';
  if (status >= 500) return `Error del servidor origen (HTTP ${status})`;
  return `Error HTTP ${status}`;
}

/** Verifica si una URL de stream responde online y entrega contenido multimedia válido. */
export async function checkStreamOnline(rawUrl, { timeoutMs = config.streamCheckTimeoutMs } = {}) {
  const url = String(rawUrl ?? '').trim();
  let parsed;
  try { parsed = new URL(url); } catch {
    return { online: false, status: null, latencyMs: 0, reason: 'URL inválida' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { online: false, status: null, latencyMs: 0, reason: 'La URL debe empezar con http:// o https://' };
  }
  if (isBlockedHost(parsed.hostname)) {
    return { online: false, status: null, latencyMs: 0, reason: 'Dirección local no permitida para verificación' };
  }

  const started = Date.now();
  try {
    let p = await probeOnce(url, { timeoutMs, useRange: true });
    if ([400, 405, 416].includes(p.status)) {
      p = await probeOnce(url, { timeoutMs, useRange: false });
    }
    const latencyMs = Date.now() - started;

    if (p.status < 200 || p.status >= 300) {
      return { online: false, status: p.status, latencyMs, reason: statusReason(p.status) };
    }

    const preview = new TextDecoder('utf-8', { fatal: false }).decode(p.bytes).trim();
    const looksPlaylist = /#EXTM3U|#EXT-X-|#EXTINF/i.test(preview);
    const looksHtml = /^<!doctype\s+html|^<html\b/i.test(preview);

    if ((p.contentType.includes('text/html') || looksHtml) && !looksPlaylist) {
      return { online: false, status: p.status, latencyMs, reason: 'Devuelve una página web (HTML) en lugar de un stream' };
    }

    if (isM3u8Path(p.finalUrl) && !looksPlaylist) {
      return { online: false, status: p.status, latencyMs, reason: 'Lista HLS (.m3u8) vacía o inválida' };
    }

    if (p.bytes.byteLength === 0 && (p.contentLength === '0' || p.status === 204)) {
      return { online: false, status: p.status, latencyMs, reason: 'Stream vacío (sin datos)' };
    }

    return { online: true, status: p.status, latencyMs, contentType: p.contentType || null, reason: null };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return {
      online: false,
      status: null,
      latencyMs,
      reason: isTimeout ? 'Sin respuesta (tiempo agotado)' : 'No se pudo conectar con el servidor',
    };
  }
}

/** Verifica un lote de URLs en paralelo con concurrencia acotada para no cargar la netbook. */
export async function checkStreamsBatch(
  urls,
  { concurrency = 12, timeoutMs = config.streamCheckTimeoutMs, onProgress = null, shouldStop = null } = {},
) {
  const unique = [...new Set(urls.map((u) => String(u ?? '').trim()).filter(Boolean))];
  const results = new Map();
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, concurrency), unique.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < unique.length) {
      if (shouldStop && shouldStop()) break;
      const idx = cursor++;
      const u = unique[idx];
      const r = await checkStreamOnline(u, { timeoutMs });
      results.set(u, r);
      if (onProgress) onProgress(u, r);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Lanza HttpError si una URL no pasa la validación básica. */
export function assertCheckBatchLimit(count, max = 500) {
  if (count > max) {
    throw new HttpError(
      400,
      'verify_batch_too_large',
      `La lista tiene ${count} enlaces nuevos para verificar online (máximo ${max} por tanda). Dividí la lista en tandas más chicas o destildá la verificación online.`,
    );
  }
}
