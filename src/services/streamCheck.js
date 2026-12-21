// Verificador rápido, preciso y liviano de streams (TV en vivo, películas y series).
// Diseñado para servidores IPTV reales y listas grandes:
// - Modo rápido (por defecto en lotes): paralelismo adaptativo por host, HEAD rápido en VOD (.mp4/.mkv),
//   fallo inmediato ante errores definitivos (DNS/refused/TLS/404) y circuit-breaker si un host entero está caído.
// - Auto-freno inteligente: si un host devuelve 403/429/503/509 (ej. max_connections=1), baja al instante
//   a 1 conexión por host y reintenta en serie para evitar falsos caídos.
// - Modo estricto: 1 conexión por host + timeout amplio (ideal para servidores IPTV muy sensibles).
import { config } from '../config.js';
import { HttpError } from '../errors.js';

export const UA_PRIMARY = 'VLC/3.0.20 LibVLC/3.0.20';
export const UA_FALLBACK = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function isBlockedHost(hostname) {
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

/** Detecta URLs con credenciales de cuenta IPTV/Xtream (suelen tener límite de conexiones simultáneas). */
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
export function splitPipeHeaders(rawUrl) {
  const s = String(rawUrl ?? '').trim();
  const pipe = s.indexOf('|');
  if (pipe < 0) return { url: s, headers: {} };
  const url = s.slice(0, pipe).trim();
  const tail = s.slice(pipe + 1);
  const headers = {};
  for (const part of tail.split('&')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    try {
      const k = decodeURIComponent(part.slice(0, eq)).trim().toLowerCase();
      const v = decodeURIComponent(part.slice(eq + 1)).trim();
      if (k === 'user-agent' && v) headers.userAgent = v;
      else if ((k === 'referer' || k === 'referrer') && v) headers.referer = v;
    } catch { /* ignorar encabezado mal formado */ }
  }
  return { url, headers };
}

function looksBinaryMedia(bytes, contentType) {
  if (/^(video|audio)\//i.test(contentType)) return true;
  if (contentType.includes('octet-stream') || contentType.includes('mp2t') || contentType.includes('mpegurl') || contentType.includes('matroska')) return true;
  if (!bytes || !bytes.byteLength) return false;
  // MPEG-TS sync byte 0x47
  if (bytes[0] === 0x47) return true;
  // MP4 / ISO BMFF ("ftyp" en offset 4)
  if (bytes.byteLength >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return true;
  // Matroska / WebM (EBML header 1A 45 DF A3)
  if (bytes.byteLength >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return true;
  // FLV ("FLV")
  if (bytes.byteLength >= 3 && bytes[0] === 0x46 && bytes[1] === 0x4c && bytes[2] === 0x56) return true;
  return false;
}

function classifyNetworkError(err) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
    return { kind: 'timeout', definitive: false, reason: 'Sin respuesta (tiempo agotado)' };
  }
  const code = String(err?.cause?.code || err?.code || '').toUpperCase();
  if (code === 'ENOTFOUND' || code === 'EAI_NONAME') {
    return { kind: 'dns', definitive: true, reason: 'Dominio inexistente (DNS)' };
  }
  if (code === 'ECONNREFUSED') {
    return { kind: 'refused', definitive: true, reason: 'Conexión rechazada por el servidor' };
  }
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
    return { kind: 'unreachable', definitive: true, reason: 'Servidor inalcanzable' };
  }
  if (/CERT|TLS|SSL|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/i.test(code)) {
    return { kind: 'tls', definitive: true, reason: 'Certificado SSL/TLS inválido' };
  }
  return { kind: 'network', definitive: false, reason: 'No se pudo conectar con el servidor' };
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
      // Para video/TS en vivo alcanza el primer bloque no vacío; para playlists leemos hasta 128-2048 B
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

async function probeHead(url, { timeoutMs, userAgent, referer }) {
  const headers = {
    'user-agent': userAgent || UA_PRIMARY,
    accept: '*/*',
    connection: 'close',
    ...(referer ? { referer } : {}),
  };
  const res = await fetch(url, {
    method: 'HEAD',
    redirect: 'follow',
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  });
  res.body?.cancel?.().catch(() => {});
  return {
    status: res.status,
    contentType: (res.headers.get('content-type') || '').toLowerCase(),
    contentLength: res.headers.get('content-length'),
    finalUrl: res.url || url,
  };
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
export async function checkStreamOnline(
  rawUrl,
  { timeoutMs = config.streamCheckTimeoutMs, headers = null, retry = true, speed = 'strict', onRateLimit = null, runSerializedRetry = null } = {},
) {
  const split = splitPipeHeaders(rawUrl);
  const url = split.url;
  let parsed;
  try { parsed = new URL(url); } catch {
    return { online: false, status: null, latencyMs: 0, reason: 'URL inválida', errorKind: 'invalid' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { online: false, status: null, latencyMs: 0, reason: 'La URL debe empezar con http:// o https://', errorKind: 'invalid' };
  }
  if (isBlockedHost(parsed.hostname)) {
    return { online: false, status: null, latencyMs: 0, reason: 'Dirección local no permitida para verificación', errorKind: 'blocked' };
  }

  const customUa = headers?.userAgent || split.headers.userAgent || null;
  const referer = headers?.referer || split.headers.referer || null;
  const isVod = isVodFilePath(url) && !isPlaylistPath(url);
  const isFast = speed === 'fast';
  const started = Date.now();

  // Atajo liviano para archivos VOD (.mp4/.mkv/.avi): HEAD primero; si confirma media válida o 404/410, evita bajar cuerpo
  if (isVod && isFast) {
    try {
      const h = await probeHead(url, { timeoutMs: Math.min(timeoutMs, 3500), userAgent: customUa || UA_PRIMARY, referer });
      if (h.status === 404 || h.status === 410) {
        return { online: false, status: h.status, latencyMs: Date.now() - started, reason: statusReason(h.status) };
      }
      if (h.status >= 200 && h.status < 300) {
        if (h.contentLength === '0' || h.status === 204) {
          return { online: false, status: h.status, latencyMs: Date.now() - started, reason: 'Stream vacío (sin datos)' };
        }
        const mediaCt = /^(video|audio)\//i.test(h.contentType) || h.contentType.includes('octet-stream') || h.contentType.includes('matroska');
        const hasLen = h.contentLength && Number(h.contentLength) > 0 && !h.contentType.includes('text/');
        if ((mediaCt || hasLen) && !h.contentType.includes('text/html')) {
          return { online: true, status: h.status, latencyMs: Date.now() - started, contentType: h.contentType || null, reason: null };
        }
      }
    } catch (err) {
      const info = classifyNetworkError(err);
      if (info.definitive) {
        return { online: false, status: null, latencyMs: Date.now() - started, reason: info.reason, errorKind: info.kind };
      }
      // Timeout o error no definitivo en HEAD: cae al GET normal con timeout completo solo si no fue timeout
      if (info.kind === 'timeout') {
        return { online: false, status: null, latencyMs: Date.now() - started, reason: info.reason, errorKind: info.kind };
      }
    }
  }

  const tryProbe = async ({ useRange, userAgent }) => {
    try {
      const p = await probeOnce(url, { timeoutMs, useRange, userAgent, referer });
      return { ok: true, p };
    } catch (err) {
      const info = classifyNetworkError(err);
      return {
        ok: false,
        transient: !info.definitive,
        errorKind: info.kind,
        result: {
          online: false,
          status: null,
          latencyMs: Date.now() - started,
          reason: info.reason,
          errorKind: info.kind,
        },
      };
    }
  };

  let attempt = await tryProbe({ useRange: isVod, userAgent: customUa || UA_PRIMARY });

  // Si un host respondió 403/429/503/509, avisar inmediatamente al lote para bajar a 1 conexión/host
  const hitRateLimit = attempt.ok && [403, 429, 503, 509].includes(attempt.p.status);
  if (hitRateLimit && onRateLimit) onRateLimit(attempt.p.status);

  const execRetry = (fn) => (runSerializedRetry ? runSerializedRetry(fn) : fn());

  // Reintento 1: si rechazó Range o User-Agent (400/401/403/405/406/416/501), probar sin Range y con UA de navegador
  if (attempt.ok && [400, 401, 403, 405, 406, 416, 501].includes(attempt.p.status) && retry) {
    const nextUa = (customUa || UA_PRIMARY) === UA_FALLBACK ? UA_PRIMARY : UA_FALLBACK;
    attempt = await execRetry(async () => {
      await sleep(hitRateLimit ? 180 : 80);
      return tryProbe({ useRange: false, userAgent: nextUa });
    });
  }

  // Reintento 2: ante 429/502/503/504/509 siempre reintentar 1 vez; ante timeout/red solo en modo estricto
  const isTransientStatus = attempt.ok && [429, 502, 503, 504, 509].includes(attempt.p.status);
  const shouldRetryNet = attempt.transient && (!isFast || attempt.errorKind === 'network');
  if ((isTransientStatus || shouldRetryNet) && retry) {
    if (isTransientStatus && onRateLimit) onRateLimit(attempt.p.status);
    attempt = await execRetry(async () => {
      await sleep(isTransientStatus ? (isFast ? 350 : 900) : 350);
      return tryProbe({ useRange: false, userAgent: customUa || UA_PRIMARY });
    });
  }

  if (!attempt.ok) return attempt.result;
  return evaluateProbe(attempt.p, Date.now() - started);
}

/**
 * Verifica un lote de URLs en paralelo con paralelismo adaptativo por host y circuit-breaker:
 * - Modo 'fast' (por defecto): hasta 24 workers globales, 6 por CDN / 2 por cuenta IPTV, timeout ~4.5 s,
 *   HEAD liviano en VOD, fallo inmediato en DNS/refused/TLS y corte automático si un host entero está muerto.
 * - Si cualquier host devuelve 403/429/503/509, baja al instante a 1 conexión/host y serializa el reintento.
 * - Modo 'strict': máx. 1 conexión/host en cuentas IPTV (2 en CDN) + timeout completo (8 s).
 */
export async function checkStreamsBatch(
  urls,
  {
    concurrency = null,
    timeoutMs = null,
    speed = 'fast',
    headersByUrl = null,
    onProgress = null,
    shouldStop = null,
  } = {},
) {
  const unique = [...new Set(urls.map((u) => String(u ?? '').trim()).filter(Boolean))];
  const results = new Map();
  if (!unique.length) return results;

  const isFast = speed !== 'strict';
  const effConcurrency = concurrency ?? (isFast ? 24 : 10);
  const effTimeout = timeoutMs ?? (isFast ? Math.min(config.streamCheckTimeoutMs, 4500) : config.streamCheckTimeoutMs);

  // Agrupar por host y alternar (round-robin) para maximizar paralelismo entre servidores distintos
  const queuesByHost = new Map();
  const hostState = new Map();
  for (const u of unique) {
    let host = 'other';
    try { host = new URL(splitPipeHeaders(u).url).host.toLowerCase(); } catch { /* noop */ }
    if (!queuesByHost.has(host)) {
      queuesByHost.set(host, []);
      const account = looksAccountBound(u);
      hostState.set(host, {
        active: 0,
        max: isFast ? (account ? 2 : 6) : (account ? 1 : 2),
        delayMs: isFast ? 0 : (account ? 80 : 0),
        nextAllowedAt: 0,
        successes: 0,
        httpReplies: 0,
        consecutiveHardFails: 0,
        consecutiveTimeouts: 0,
        deadReason: null,
        retryChain: Promise.resolve(),
      });
    }
    queuesByHost.get(host).push(u);
  }

  const hosts = [...queuesByHost.keys()];
  let hostCursor = 0;
  let remaining = unique.length;

  const markHostDead = (host, st, reason) => {
    if (st.deadReason) return;
    st.deadReason = reason;
    // Vaciar de golpe los enlaces pendientes de este host caído para no desperdiciar segundos en cada uno
    const qList = queuesByHost.get(host);
    if (qList?.length) {
      const drained = qList.splice(0, qList.length);
      for (const u of drained) {
        const res = { online: false, status: null, latencyMs: 0, reason, errorKind: 'host_dead' };
        results.set(u, res);
        remaining--;
        if (onProgress) onProgress(u, res);
      }
    }
  };

  const pickNext = () => {
    const now = Date.now();
    let earliestWait = Infinity;
    for (let tried = 0; tried < hosts.length; tried++) {
      const h = hosts[(hostCursor + tried) % hosts.length];
      const qList = queuesByHost.get(h);
      if (!qList.length) continue;
      const st = hostState.get(h);
      if (st.deadReason) continue;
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
    return { waitMs: earliestWait === Infinity ? 30 : Math.min(earliestWait, 120) };
  };

  const workerCount = Math.min(Math.max(1, effConcurrency), unique.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (remaining > 0) {
      if (shouldStop && shouldStop()) break;
      const next = pickNext();
      if (!next.url) {
        if (remaining <= 0) break;
        await sleep(next.waitMs);
        continue;
      }
      const { host, url } = next;
      const st = hostState.get(host);
      try {
        if (st.deadReason) {
          const res = { online: false, status: null, latencyMs: 0, reason: st.deadReason, errorKind: 'host_dead' };
          results.set(url, res);
          if (onProgress) onProgress(url, res);
          continue;
        }
        const hdrs = headersByUrl?.get?.(url) || null;
        const onRateLimit = () => {
          st.max = 1;
          st.delayMs = Math.max(st.delayMs, isFast ? 120 : 250);
        };
        const runSerializedRetry = (fn) => {
          const nextStep = st.retryChain.then(fn, fn);
          st.retryChain = nextStep.then(() => {}, () => {});
          return nextStep;
        };
        const r = await checkStreamOnline(url, {
          timeoutMs: effTimeout,
          headers: hdrs,
          speed,
          onRateLimit,
          runSerializedRetry,
        });
        results.set(url, r);

        if (r.online) {
          st.successes++;
          st.httpReplies++;
          st.consecutiveHardFails = 0;
          st.consecutiveTimeouts = 0;
        } else if (r.status) {
          st.httpReplies++;
          st.consecutiveHardFails = 0;
          st.consecutiveTimeouts = 0;
          if ([403, 429, 503, 509].includes(r.status)) onRateLimit();
        } else if (r.errorKind === 'dns' || r.errorKind === 'refused' || r.errorKind === 'unreachable' || r.errorKind === 'tls') {
          st.consecutiveHardFails++;
          const threshold = r.errorKind === 'dns' ? 2 : 3;
          if (st.httpReplies === 0 && st.consecutiveHardFails >= threshold) {
            markHostDead(host, st, `${r.reason} (servidor caído)`);
          }
        } else if (r.errorKind === 'timeout' || r.errorKind === 'network') {
          st.consecutiveTimeouts++;
          if (st.httpReplies === 0 && st.consecutiveTimeouts >= 8) {
            markHostDead(host, st, 'Servidor sin respuesta (caído)');
          }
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
