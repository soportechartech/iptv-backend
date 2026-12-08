// Enriquecimiento gratuito de películas y series usando TMDB (portada, sinopsis, año, puntuación y reparto).
import { q } from '../db.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { getSettings } from './settings.js';

const IMG_POSTER = 'https://image.tmdb.org/t/p/w500';
const IMG_BACKDROP = 'https://image.tmdb.org/t/p/w780';

/** Limpia etiquetas comunes de listas IPTV (1080p, LAT, DUAL, [HD], S01E01, etc.) para mejorar búsquedas en TMDB. */
export function cleanTitleForSearch(raw) {
  let s = String(raw ?? '').trim();
  s = s.replace(/\s*S\d{1,2}\s*E\d{1,3}.*$/i, '');
  let year = null;
  const ym = s.match(/[([]\s*((?:19|20)\d{2})\s*[)\]]/);
  if (ym) { year = ym[1]; s = s.replace(ym[0], ' '); }
  s = s.replace(/\[[^\]]*\]/g, ' ');
  s = s.replace(/\((?:latino|lat|esp|castellano|sub|subtitulada|dual|hd|fhd|4k|uhd|cam|ts|dvd|web|bluray)[^)]*\)/gi, ' ');
  s = s.replace(/\b(?:2160p|1080p|720p|480p|4k|uhd|fhd|hd|hdr|latino|lat|castellano|esp|subtitulada|sub|dual|audio|bluray|webrip|web-dl|h264|x264|x265|hevc)\b/gi, ' ');
  s = s.replace(/[._|]+/g, ' ').replace(/\s*[-–:]\s*$/, '').replace(/\s+/g, ' ').trim();
  if (!year) {
    const tailY = s.match(/\s+((?:19|20)\d{2})$/);
    if (tailY && s.length > 6) { year = tailY[1]; s = s.slice(0, -tailY[0].length).trim(); }
  }
  return { query: s || String(raw ?? '').trim(), year };
}

export async function resolveTmdbKey() {
  const s = await getSettings();
  return String(s.tmdb_api_key || config.tmdbApiKey || '').trim();
}

async function tmdbFetch(path, params, apiKey) {
  const isBearer = apiKey.length > 45 || apiKey.startsWith('eyJ');
  const qs = new URLSearchParams(params);
  if (!isBearer) qs.set('api_key', apiKey);
  const url = `${config.tmdbBaseUrl}${path}?${qs}`;
  const res = await fetch(url, {
    headers: isBearer ? { authorization: `Bearer ${apiKey}`, accept: 'application/json' } : { accept: 'application/json' },
    signal: AbortSignal.timeout(12000),
  });
  if (res.status === 401) throw new HttpError(401, 'tmdb_invalid_key', 'La clave de TMDB no es válida. Revisala en Ajustes.');
  if (res.status === 429) throw new HttpError(429, 'tmdb_rate_limit', 'TMDB pidió esperar unos segundos. Probá de nuevo en un momento.');
  if (!res.ok) throw new HttpError(502, 'tmdb_error', `TMDB respondió HTTP ${res.status}`);
  return res.json();
}

/** Busca en TMDB (película o serie) y devuelve portada, descripción, reparto, año, géneros y puntuación. */
export async function lookupTmdb({ title, type = 'movie', apiKey, year = null }) {
  if (!['movie', 'series'].includes(type)) return null;
  const cleaned = cleanTitleForSearch(title);
  const query = cleaned.query;
  const targetYear = year || cleaned.year;
  if (!query) return null;

  const isMovie = type === 'movie';
  const searchParams = { query, language: 'es-ES', include_adult: 'false' };
  if (targetYear) searchParams[isMovie ? 'year' : 'first_air_date_year'] = String(targetYear);

  let data = await tmdbFetch(isMovie ? '/search/movie' : '/search/tv', searchParams, apiKey);
  if ((!data?.results || !data.results.length) && targetYear) {
    delete searchParams[isMovie ? 'year' : 'first_air_date_year'];
    data = await tmdbFetch(isMovie ? '/search/movie' : '/search/tv', searchParams, apiKey);
  }
  const hit = data?.results?.[0];
  if (!hit?.id) return null;

  const detail = await tmdbFetch(`/${isMovie ? 'movie' : 'tv'}/${hit.id}`, { language: 'es-ES', append_to_response: 'credits' }, apiKey);
  let overview = String(detail?.overview || hit.overview || '').trim();
  if (!overview) {
    const en = await tmdbFetch(`/${isMovie ? 'movie' : 'tv'}/${hit.id}`, { language: 'en-US' }, apiKey).catch(() => null);
    overview = String(en?.overview || '').trim();
  }
  const posterPath = detail?.poster_path || hit.poster_path || null;
  const backdropPath = detail?.backdrop_path || hit.backdrop_path || null;
  const rawDate = detail?.release_date || detail?.first_air_date || hit.release_date || hit.first_air_date || '';
  const cast = (detail?.credits?.cast ?? [])
    .map((c) => String(c?.name ?? '').trim())
    .filter(Boolean)
    .slice(0, 6);
  const genres = (detail?.genres ?? [])
    .map((g) => String(g?.name ?? '').trim())
    .filter(Boolean)
    .slice(0, 3);
  const vote = Number(detail?.vote_average ?? hit.vote_average ?? 0);

  return {
    tmdbId: hit.id,
    posterUrl: posterPath ? `${IMG_POSTER}${posterPath}` : null,
    backdropUrl: backdropPath ? `${IMG_BACKDROP}${backdropPath}` : null,
    overview: overview ? overview.slice(0, 1200) : null,
    cast,
    genres,
    year: rawDate ? rawDate.slice(0, 4) : (targetYear ? String(targetYear) : null),
    rating: vote > 0 ? vote.toFixed(1) : null,
  };
}

/** Enriquecimiento individual de una película o serie (guarda portada, sinopsis y reparto). */
export async function enrichCatalogItem(itemId, { force = true, apiKey = null } = {}) {
  const key = apiKey || await resolveTmdbKey();
  if (!key) throw new HttpError(400, 'tmdb_not_configured', 'Configurá primero tu clave gratuita de TMDB en Ajustes (o TMDB_API_KEY en .env)');

  let r;
  try { r = await q('select * from catalog_items where id=$1', [itemId]); }
  catch (err) { if (err.code === '22P02') throw new HttpError(404, 'item_not_found', 'Contenido no encontrado'); throw err; }
  const item = r.rows[0];
  if (!item) throw new HttpError(404, 'item_not_found', 'Contenido no encontrado');
  if (!['movie', 'series'].includes(item.type)) {
    throw new HttpError(400, 'not_vod', 'Solo las películas y series se actualizan con TMDB');
  }

  const curMeta = (item.metadata && typeof item.metadata === 'object') ? item.metadata : {};
  const searchTitle = item.type === 'series' && curMeta.series ? curMeta.series : item.title;
  const info = await lookupTmdb({ title: searchTitle, type: item.type, apiKey: key, year: curMeta.year || null });
  if (!info) return { found: false, item };

  const patchMeta = {
    ...(info.tmdbId ? { tmdbId: info.tmdbId } : {}),
    ...(info.overview ? { overview: info.overview } : {}),
    ...(info.cast.length ? { cast: info.cast } : {}),
    ...(info.genres.length ? { genres: info.genres } : {}),
    ...(info.year ? { year: info.year } : {}),
    ...(info.rating ? { rating: info.rating } : {}),
    ...(info.backdropUrl ? { backdropUrl: info.backdropUrl } : {}),
  };
  const nextLogo = (force || !item.logo_url) && info.posterUrl ? info.posterUrl : item.logo_url;

  const updated = (await q(
    `update catalog_items
        set logo_url=$1, metadata = coalesce(metadata, '{}'::jsonb) || $2::jsonb, updated_at=now()
      where id=$3 returning *`,
    [nextLogo, JSON.stringify(patchMeta), item.id],
  )).rows[0];

  // Si es serie, propagar portada y sinopsis a los demás episodios de la misma serie
  if (item.type === 'series' && curMeta.series) {
    await q(
      `update catalog_items
          set logo_url = case when $1::boolean or logo_url is null then coalesce($2, logo_url) else logo_url end,
              metadata = coalesce(metadata, '{}'::jsonb) || $3::jsonb,
              updated_at = now()
        where type='series' and id<>$4 and lower(coalesce(metadata->>'series','')) = lower($5)`,
      [Boolean(force), info.posterUrl, JSON.stringify(patchMeta), item.id, curMeta.series],
    );
  }

  return { found: true, item: updated, tmdb: info };
}

/** Actualiza en lote películas o series sin portada o sin sinopsis (o todas si force=true). */
export async function enrichCatalogBatch({ type = 'movie', force = false, limit = 40 } = {}) {
  if (!['movie', 'series'].includes(type)) throw new HttpError(400, 'invalid_type', 'type debe ser movie o series');
  const key = await resolveTmdbKey();
  if (!key) throw new HttpError(400, 'tmdb_not_configured', 'Configurá primero tu clave gratuita de TMDB en Ajustes (o TMDB_API_KEY en .env)');

  const max = Math.min(Math.max(Number(limit) || 40, 1), 100);
  const whereMissing = force ? '' : "and (logo_url is null or coalesce(metadata->>'overview','') = '')";
  const rows = (await q(
    `select id, type, title, logo_url, metadata from catalog_items
      where type=$1 ${whereMissing} order by updated_at desc limit $2`,
    [type, max],
  )).rows;

  let enriched = 0, notFound = 0, failed = 0;
  const seenSeries = new Set();
  for (const row of rows) {
    if (type === 'series') {
      const sname = String(row.metadata?.series || row.title).toLowerCase();
      if (seenSeries.has(sname)) continue;
      seenSeries.add(sname);
    }
    try {
      const res = await enrichCatalogItem(row.id, { force, apiKey: key });
      if (res.found) enriched++; else notFound++;
    } catch (err) {
      if (err.code === 'tmdb_invalid_key') throw err;
      failed++;
    }
  }
  return { checked: rows.length, enriched, notFound, failed };
}

/** Dispara enriquecimiento silencioso en segundo plano si hay clave TMDB configurada. */
export function scheduleAutoEnrich(itemId) {
  resolveTmdbKey().then((key) => {
    if (!key) return;
    return enrichCatalogItem(itemId, { force: false, apiKey: key });
  }).catch(() => {});
}

export function scheduleAutoEnrichBatch(type) {
  if (!['movie', 'series'].includes(type)) return;
  resolveTmdbKey().then((key) => {
    if (!key) return;
    return enrichCatalogBatch({ type, force: false, limit: 25 });
  }).catch(() => {});
}
