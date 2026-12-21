// Importación de listas desde servidores Xtream Codes (TV en vivo, Películas VOD y Series).
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { importCatalogEntries } from './catalog.js';

const USER_AGENT = 'AstralTV-Android/1.0 (Linux; Android 13; ExoPlayer)';
const VALID_TYPES = ['live', 'movie', 'series'];

function isBlockedHost(hostname) {
  if (config.allowPrivateStreamCheck) return false;
  const h = String(hostname ?? '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1' || h === '0.0.0.0') return true;
  if (/^127\./.test(h) || /^169\.254\./.test(h) || /^fe80:/i.test(h)) return true;
  return false;
}

export function normalizeXtreamServer(raw) {
  let u = String(raw ?? '').trim();
  if (!u) throw new HttpError(400, 'server_required', 'Ingresá la URL del servidor Xtream');
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  let parsed;
  try { parsed = new URL(u); } catch { throw new HttpError(400, 'invalid_server', 'URL de servidor Xtream inválida'); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(400, 'invalid_server', 'La URL del servidor Xtream debe empezar con http:// o https://');
  }
  if (isBlockedHost(parsed.hostname)) {
    throw new HttpError(400, 'blocked_server', 'Dirección local no permitida para servidor Xtream');
  }
  const cleanPath = parsed.pathname.replace(/\/(player_api\.php|get\.php|panel_api\.php).*$/i, '').replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

function cleanExt(raw, fallback = 'mp4') {
  const e = String(raw ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  return e || fallback;
}

function cleanLogo(raw) {
  const u = String(raw ?? '').trim();
  return /^https?:\/\/.+/i.test(u) ? u : null;
}

function parseList(raw, max = 6) {
  if (Array.isArray(raw)) return raw.map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, max);
  return String(raw ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, max);
}

async function xtreamFetch(base, username, password, action = null, extra = {}) {
  const qs = new URLSearchParams({ username, password });
  if (action) qs.set('action', action);
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  }
  let res;
  try {
    res = await fetch(`${base}/player_api.php?${qs}`, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      redirect: 'follow',
      signal: AbortSignal.timeout(25000),
    });
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new HttpError(502, 'xtream_unreachable', isTimeout ? 'El servidor Xtream tardó demasiado en responder' : 'No se pudo conectar al servidor Xtream');
  }
  if (res.status === 401 || res.status === 403) {
    throw new HttpError(401, 'xtream_auth_failed', 'Usuario o clave de Xtream rechazados por el servidor');
  }
  if (!res.ok) {
    throw new HttpError(502, 'xtream_error', `El servidor Xtream respondió HTTP ${res.status}`);
  }
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(502, 'xtream_invalid_json', 'El servidor no devolvió una respuesta Xtream válida');
  }
}

async function authenticateXtream(base, username, password) {
  const info = await xtreamFetch(base, username, password);
  const ui = info?.user_info;
  if (!ui || Number(ui.auth) === 0) {
    throw new HttpError(401, 'xtream_auth_failed', 'Usuario o clave de Xtream incorrectos');
  }
  const status = String(ui.status ?? 'Active');
  if (/expired|disabled|banned/i.test(status)) {
    throw new HttpError(403, 'xtream_inactive', `La cuenta Xtream no está activa (${status})`);
  }
  return {
    status,
    expDate: ui.exp_date && Number(ui.exp_date) > 0 ? new Date(Number(ui.exp_date) * 1000).toISOString() : null,
    maxConnections: ui.max_connections ? Number(ui.max_connections) : null,
    activeCons: ui.active_cons ? Number(ui.active_cons) : 0,
  };
}

function catActionOf(type) {
  if (type === 'movie') return 'get_vod_categories';
  if (type === 'series') return 'get_series_categories';
  return 'get_live_categories';
}

/** Verifica la conexión Xtream y devuelve estado de cuenta + categorías disponibles para la sección elegida. */
export async function inspectXtream({ serverUrl, username, password, type = 'live' } = {}) {
  if (!VALID_TYPES.includes(type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');
  const base = normalizeXtreamServer(serverUrl);
  const user = String(username ?? '').trim();
  const pass = String(password ?? '').trim();
  if (!user || !pass) throw new HttpError(400, 'credentials_required', 'Ingresá usuario y clave de Xtream');

  const account = await authenticateXtream(base, user, pass);
  const rawCats = await xtreamFetch(base, user, pass, catActionOf(type));
  const categories = Array.isArray(rawCats)
    ? rawCats.map((c) => ({ id: String(c.category_id ?? ''), name: String(c.category_name ?? 'Sin nombre').trim() })).filter((c) => c.id)
    : [];
  return { account, type, categories };
}

/** Importa TV en vivo, Películas o Series desde un servidor Xtream Codes al catálogo central. */
export async function importXtream({
  serverUrl, username, password, type = 'live', liveFormat = 'm3u8', asyncMode = 'auto',
  xtreamCategoryId = null, mode = 'merge', skipDuplicates = false, verifyOnline = false,
  verifySpeed = 'fast',
  categoryId = null, categoryName = null, forceCategory = false,
} = {}) {
  if (!VALID_TYPES.includes(type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');
  const base = normalizeXtreamServer(serverUrl);
  const user = String(username ?? '').trim();
  const pass = String(password ?? '').trim();
  if (!user || !pass) throw new HttpError(400, 'credentials_required', 'Ingresá usuario y clave de Xtream');

  await authenticateXtream(base, user, pass);
  const rawCats = await xtreamFetch(base, user, pass, catActionOf(type));
  const catMap = new Map();
  if (Array.isArray(rawCats)) {
    for (const c of rawCats) catMap.set(String(c.category_id ?? ''), String(c.category_name ?? 'General').trim() || 'General');
  }

  const encUser = encodeURIComponent(user);
  const encPass = encodeURIComponent(pass);
  const catFilter = xtreamCategoryId ? { category_id: String(xtreamCategoryId) } : {};
  const entries = [];

  if (type === 'live') {
    const ext = liveFormat === 'ts' ? 'ts' : 'm3u8';
    const streams = await xtreamFetch(base, user, pass, 'get_live_streams', catFilter);
    if (Array.isArray(streams)) {
      for (const s of streams) {
        if (!s?.stream_id) continue;
        entries.push({
          title: String(s.name ?? 'Canal sin nombre').trim(),
          url: `${base}/live/${encUser}/${encPass}/${s.stream_id}.${ext}`,
          attrs: {
            'group-title': catMap.get(String(s.category_id ?? '')) || 'TV en vivo',
            'tvg-logo': cleanLogo(s.stream_icon) || '',
            'tvg-id': String(s.epg_channel_id ?? '').trim(),
          },
          metadata: {},
        });
      }
    }
  } else if (type === 'movie') {
    const streams = await xtreamFetch(base, user, pass, 'get_vod_streams', catFilter);
    if (Array.isArray(streams)) {
      for (const s of streams) {
        if (!s?.stream_id) continue;
        const ext = cleanExt(s.container_extension, 'mp4');
        const rating = Number(s.rating_5based ? Number(s.rating_5based) * 2 : s.rating);
        entries.push({
          title: String(s.name ?? 'Película sin nombre').trim(),
          url: `${base}/movie/${encUser}/${encPass}/${s.stream_id}.${ext}`,
          attrs: {
            'group-title': catMap.get(String(s.category_id ?? '')) || 'Películas',
            'tvg-logo': cleanLogo(s.stream_icon) || '',
          },
          metadata: rating > 0 ? { rating: rating.toFixed(1) } : {},
        });
      }
    }
  } else {
    const list = await xtreamFetch(base, user, pass, 'get_series', catFilter);
    const seriesArr = Array.isArray(list) ? list.filter((s) => s?.series_id) : [];
    if (seriesArr.length > 80) {
      throw new HttpError(
        400,
        'xtream_too_many_series',
        `Hay ${seriesArr.length} series en esta selección (máximo 80 por tanda). Tocá "🔍 Conectar y ver categorías" y elegí una categoría puntual para importar sin saturar el servidor.`,
      );
    }
    let cursor = 0;
    const workers = Array.from({ length: Math.min(6, seriesArr.length) }, async () => {
      while (cursor < seriesArr.length) {
        const s = seriesArr[cursor++];
        let detail;
        try {
          detail = await xtreamFetch(base, user, pass, 'get_series_info', { series_id: s.series_id });
        } catch {
          continue;
        }
        const info = detail?.info ?? {};
        const seriesName = String(info.name || s.name || 'Serie').trim();
        const cover = cleanLogo(info.cover || s.cover);
        const overview = String(info.plot || s.plot || '').trim().slice(0, 1200) || undefined;
        const cast = parseList(info.cast || s.cast, 6);
        const genres = parseList(info.genre || s.genre, 3);
        const rawDate = String(info.releaseDate || s.releaseDate || '');
        const year = rawDate.match(/(?:19|20)\d{2}/)?.[0] || undefined;
        const ratingNum = Number(info.rating || s.rating || 0);
        const rating = ratingNum > 0 ? ratingNum.toFixed(1) : undefined;
        const group = catMap.get(String(s.category_id ?? '')) || 'Series';
        const episodesBySeason = detail?.episodes && typeof detail.episodes === 'object' ? detail.episodes : {};
        for (const [seasonKey, eps] of Object.entries(episodesBySeason)) {
          if (!Array.isArray(eps)) continue;
          for (const ep of eps) {
            if (!ep?.id) continue;
            const season = Math.max(1, Number(ep.season ?? seasonKey) || 1);
            const epNum = Math.max(1, Number(ep.episode_num) || 1);
            const ext = cleanExt(ep.container_extension, 'mp4');
            const epTag = `S${String(season).padStart(2, '0')}E${String(epNum).padStart(2, '0')}`;
            const epName = String(ep.title ?? '').trim();
            const title = epName && !epName.toLowerCase().includes(seriesName.toLowerCase())
              ? `${seriesName} ${epTag} - ${epName}`
              : (epName || `${seriesName} ${epTag}`);
            entries.push({
              title,
              url: `${base}/series/${encUser}/${encPass}/${ep.id}.${ext}`,
              attrs: { 'group-title': group, 'tvg-logo': cover || '' },
              metadata: {
                series: seriesName,
                season,
                episode: epNum,
                ...(overview ? { overview } : {}),
                ...(cast.length ? { cast } : {}),
                ...(genres.length ? { genres } : {}),
                ...(year ? { year } : {}),
                ...(rating ? { rating } : {}),
              },
            });
          }
        }
      }
    });
    await Promise.all(workers);
  }

  if (!entries.length) {
    throw new HttpError(400, 'xtream_empty', 'No se encontraron contenidos para importar en la sección/categoría elegida');
  }

  return importCatalogEntries(entries, {
    mode,
    defaultType: type,
    source: 'xtream',
    asyncMode,
    strictType: true,
    skipDuplicates,
    verifyOnline,
    verifySpeed,
    categoryId,
    categoryName,
    forceCategory,
  });
}
