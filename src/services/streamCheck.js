// Verificador preciso y liviano de streams (canales en vivo, películas y series) antes de cargarlos al catálogo.
// Diseñado para servidores IPTV reales:
// - Limita la concurrencia POR HOST (1 en cuentas con credenciales/Xtream, 2 en CDNs) para no disparar max_connections ni 429/403.
// - No envía Range en playlists HLS (.m3u8) ni streams en vivo; solo en VOD (.mp4/.mkv).
// - Reintenta con User-Agent alternativo ante 401/403/405/406 y reintenta 1 vez ante timeouts/429/502/503.
import { config } from '../config.js';
import { HttpError } from '../errors.js';

const UA_PRIMARY = 'VLC/3.0.20 LibVLC/3.0.20';
const UA_FALLBACK = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function isBlockedHost(hostname) {
  if (config.allowPrivateStreamCheck) return false;
  const h = String(hostname ?? '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1' || h === '0.0.0.0') return true;
  if (/^127\./.test(h) || /^169\.254\./.test(h) || /^fe80:/i.test(h)) return true;
  return false;
}

function getPathname(rawUrl) {
  try { return new URL(rawUrl).pathname.toLowerCase(); } catch { return String(rawUrl ?? '').toLowerCase(); }
}

function isPlaylistPath(rawUrl) {
  const p = getPathname(rawUrl);
  return p.endsWith('.m3u8') || p.endsWith('.m3u') || p.endsWith('.mpd');
}

function isVodFilePath(rawUrl) {
  const p = getPathname(rawUrl);
  return /\.(mp4|mkv|avi|mov|webm|m4v|flv)$/.test(p);
}

/** Detecta URLs con credenciales de cuenta IPTV/Xtream (suelen tener límite de 1 conexión simultánea). */
function looksAccountBound(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (/\/(?:live|movie|series)\/[^/]+\/[^/]+\/\d+/i.test(u.pathname)) return true;
    if (u.searchParams.has('username') || u.searchParams.has('password') || u.searchParams.has('token')) return true;
    // Rutas Xtream clásicas sin prefijo /live/: /<user>/<pass>/<streamId>
    if (/^\/[^/]{3,40}\/[^/]{3,40}\/\d+(?:\.[a-z0-9]+)?$/i.test(u.pathname)) return true;
    return false;
  } catch {
    return false;
  }
}

/** Extrae encabezados incrustados estilo Kodi/IPTV: https://.../canal.m3u8|User-Agent=...&Referer=... */
function splitPipeHeaders(rawUrl) {
  const s = String(rawUrl ?? '').trim();
  const pipe = s.indexOf('|');
  if (pipe < 0) return { url: s, headers: {} };
  const url = s.slice(0, pipe).trim();
  const tail = s.slice(pipe + 1);
  const headers = {};
  for (const part of tail.split('&')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const k = decodeURIComponent(part.slice(0, eq)).trim().toLowerCase();
    const v = decodeURIComponent(part.slice(eq + 1)).trim();
    if (k === 'user-agent' && v) headers.userAgent = v;
    else if ((k === 'referer' || k === 'referrer') && v) headers.referer = v;
  }
  return { url, headers };
}

function looksBinaryMedia(bytes, contentType) {
  if (/^(video|audio)\//i.test(contentType)) return true;
  if (contentType.includes('octet-stream') || contentType.includes('mp2t') || contentType.includes('mpegurl')) return true;
  if (!bytes || !bytes.byteLength) return false;
  // MPEG-TS sync byte 0x47 (en byte 0 o repetido cada 188 bytes)
  if (bytes[0] === 0x47) return true;
  // MP4 / ISO BMFF ("ftyp" en offset 4)
  if (bytes.byteLength >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return true;
  // Matroska / WebM (EBML header 1A 45 DF A3)
  if (bytes.byteLength >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return true;
  // FLV ("FLV")
  if (bytes.byteLength >= 3 && bytes[0] === 0x46 && bytes[1] === 0x4c && bytes[2] === 0x56) return true;
  return false;
}

async function readFirstChunk(res, { maxBytes = 2048, expectText = false } = {}) {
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
      // Para video/TS en vivo alcanza el primer bloque no vacío; para playlists leemos hasta 2 KB
      if (!expectText && total > 0) break;
      if (expectText && total >= 128) break;
    }
  } catch {
    // Algunos servidores cierran el socket al cortar el stream; si ya leímos bytes, sirve igual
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

async function probeOnce(url, { timeoutMs, useRange, userAgent, referer }) {
  const headers = {
    'user-agent': userAgent || UA_PRIMARY,
    accept: '*/*',
    connection: 'close',
    ...(referer ? { referer } : {}),
    ...(useRange ? { range: 'bytes=0-4095' } : {}),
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
  const expectText = isPlaylistPath(finalUrl) || contentType.includes('mpegurl') || contentType.includes('dash+xml') || contentType.includes('text/');
  const bytes = await readFirstChunk(res, { maxBytes: 2048, expectText });
  return { status, contentType, contentLength, finalUrl, bytes };
}

function statusReason(status) {
  if (status === 404) return 'No encontrado (HTTP 404)';
  if (status === 403) return 'Acceso denegado (HTTP 403)';
  if (status === 401) return 'Requiere autenticación (HTTP 401)';
  if (status === 410) return 'Enlace vencido (HTTP 410)';
  if (status === 429) return 'Límite de peticiones del servidor (HTTP 429)';
  if (status === 509) return 'Límite de conexiones alcanzado (HTTP 509)';
  if (status >= 500) return `Error del servidor origen (HTTP ${status})`;
  return `Error HTTP ${status}`;
}

function evaluateProbe(p, latencyMs) {
  if (p.status < 200 || p.status >= 300) {
    return { online: false, status: p.status, latencyMs, reason: statusReason(p.status) };
  }

  const binary = looksBinaryMedia(p.bytes, p.contentType);
  const preview = binary ? '' : new TextDecoder('utf-8', { fatal: false }).decode(p.bytes).replace(/^\uFEFF/, '').trim();
  const looksPlaylist = /#EXTM3U|#EXT-X-|#EXTINF|<MPD\b/i.test(preview);
  const looksHtml = !binary && /^(?:<!doctype\s+html|<html\b|<head\b|<body\b)/i.test(preview);

  if ((p.contentType.includes('text/html') || looksHtml) && !looksPlaylist && !binary) {
    return { online: false, status: p.status, latencyMs, reason: 'Devuelve una página web (HTML) en lugar de un stream' };
  }

  // Si es .m3u8/.mpd, aceptar playlist válida O stream binario directo (algunos servidores Xtream devuelven TS en .m3u8)
  if (isPlaylistPath(p.finalUrl) && !looksPlaylist && !binary) {
    return { online: false, status: p.status, latencyMs, reason: 'Lista HLS/DASH vacía o inválida' };
  }

  if (p.bytes.byteLength === 0 && (p.contentLength === '0' || p.status === 204)) {
    return { online: false, status: p.status, latencyMs, reason: 'Stream vacío (sin datos)' };
  }

  return { online: true, status: p.status, latencyMs, contentType: p.contentType || null, reason: null };
}

/** Verifica si una URL de stream responde online y entrega contenido multimedia válido. */
export async function checkStreamOnline(rawUrl, { timeoutMs = config.streamCheckTimeoutMs, headers = null, retry = true } = {}) {
  const split = splitPipeHeaders(rawUrl);
  const url = split.url;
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

  const customUa = headers?.userAgent || split.headers.userAgent || null;
  const referer = headers?.referer || split.headers.referer || null;
  const initialUseRange = isVodFilePath(url) && !isPlaylistPath(url);
  const started = Date.now();

  const tryProbe = async ({ useRange, userAgent }) => {
    try {
      const p = await probeOnce(url, { timeoutMs, useRange, userAgent, referer });
      return { ok: true, p };
    } catch (err) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      return {
        ok: false,
        transient: true,
        result: {
          online: false,
          status: null,
          latencyMs: Date.now() - started,
          reason: isTimeout ? 'Sin respuesta (tiempo agotado)' : 'No se pudo conectar con el servidor',
        },
      };
    }
  };

  let attempt = await tryProbe({ useRange: initialUseRange, userAgent: customUa || UA_PRIMARY });

  // Reintento 1: si rechazó Range o User-Agent (400/401/403/405/406/416/501), probar sin Range y con UA de navegador
  if (attempt.ok && [400, 401, 403, 405, 406, 416, 501].includes(attempt.p.status) && retry) {
    const nextUa = (customUa || UA_PRIMARY) === UA_FALLBACK ? UA_PRIMARY : UA_FALLBACK;
    await sleep(150);
    attempt = await tryProbe({ useRange: false, userAgent: nextUa });
  }

  // Reintento 2: si fue error transitorio (429/502/503/504/509 o timeout/red), esperar y reintentar 1 vez
  const isTransientStatus = attempt.ok && [429, 502, 503, 504, 509].includes(attempt.p.status);
  if ((attempt.transient || isTransientStatus) && retry) {
    await sleep(isTransientStatus ? 900 : 500);
    attempt = await tryProbe({ useRange: false, userAgent: customUa || UA_PRIMARY });
  }

  if (!attempt.ok) return attempt.result;
  return evaluateProbe(attempt.p, Date.now() - started);
}

/**
 * Verifica un lote de URLs en paralelo respetando límites POR HOST:
 * - Cuentas con credenciales/Xtream: máx. 1 conexión a la vez por servidor + pausa corta (evita falsos caídos por max_connections).
 * - Otros servidores/CDNs: máx. 2 conexiones a la vez por host (hasta `concurrency` globales entre hosts distintos).
 * - Throttling adaptativo: si un host devuelve 403/429/503/509, baja automáticamente a 1 conexión + 400 ms de pausa.
 */
export async function checkStreamsBatch(
  urls,
  { concurrency = 12, timeoutMs = config.streamCheckTimeoutMs, headersByUrl = null, onProgress = null, shouldStop = null } = {},
) {
  const unique = [...new Set(urls.map((u) => String(u ?? '').trim()).filter(Boolean))];
  const results = new Map();
  if (!unique.length) return results;

  // Agrupar por host y alternar (round-robin) para aprovechar paralelismo entre servidores distintos sin saturar uno solo
  const queuesByHost = new Map();
  const hostState = new Map(); // host -> { active, max, delayMs, nextAllowedAt }
  for (const u of unique) {
    let host = 'other';
    try { host = new URL(splitPipeHeaders(u).url).host.toLowerCase(); } catch { /* noop */ }
    if (!queuesByHost.has(host)) {
      queuesByHost.set(host, []);
      const account = looksAccountBound(u);
      hostState.set(host, {
        active: 0,
        max: account ? 1 : 2,
        delayMs: account ? 120 : 0,
        nextAllowedAt: 0,
      });
    }
    queuesByHost.get(host).push(u);
  }

  const hosts = [...queuesByHost.keys()];
  let hostCursor = 0;
  let remaining = unique.length;

  const pickNext = () => {
    const now = Date.now();
    let earliestWait = Infinity;
    for (let tried = 0; tried < hosts.length; tried++) {
      const h = hosts[(hostCursor + tried) % hosts.length];
      const qList = queuesByHost.get(h);
      if (!qList.length) continue;
      const st = hostState.get(h);
      if (st.active >= st.max) continue;
      if (st.nextAllowedAt > now) {
        earliestWait = Math.min(earliestWait, st.nextAllowedAt - now);
        continue;
      }
      hostCursor = (hostCursor + tried + 1) % hosts.length;
      st.active++;
      const url = qList.shift();
      return { host: h, url };
    }
    return { waitMs: earliestWait === Infinity ? 40 : Math.min(earliestWait, 150) };
  };

  const workerCount = Math.min(Math.max(1, concurrency), unique.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (remaining > 0) {
      if (shouldStop && shouldStop()) break;
      const next = pickNext();
      if (!next.url) {
        await sleep(next.waitMs);
        continue;
      }
      const { host, url } = next;
      const st = hostState.get(host);
      try {
        const hdrs = headersByUrl?.get?.(url) || null;
        const r = await checkStreamOnline(url, { timeoutMs, headers: hdrs });
        results.set(url, r);
        // Throttling adaptativo si este servidor nos limitó conexiones
        if (!r.online && [403, 429, 503, 509].includes(r.status)) {
          st.max = 1;
          st.delayMs = Math.max(st.delayMs, 350);
        }
        if (onProgress) onProgress(url, r);
      } finally {
        st.active--;
        if (st.delayMs > 0) st.nextAllowedAt = Date.now() + st.delayMs;
        remaining--;
      }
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
