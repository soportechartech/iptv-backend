import { q, tx } from '../db.js';
import { HttpError } from '../errors.js';
import { cleanTitleForSearch, scheduleAutoEnrich, scheduleAutoEnrichBatch } from './tmdb.js';
import { checkStreamOnline, checkStreamsBatch, isBlockedHost, UA_PRIMARY, UA_FALLBACK } from './streamCheck.js';
import { startImportJob } from './importJobs.js';

const VALID_TYPES = ['live', 'movie', 'series'];
const MAX_M3U_BYTES = 50 * 1024 * 1024;
const SYNC_ONLINE_LIMIT = 40;
const SYNC_BULK_LIMIT = 800;

// Parser M3U/M3U8 extendido: #EXTINF:-1 tvg-id="" tvg-logo="" group-title="",Nombre
export function parseM3U(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const out = [];
  let cur = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const attrs = {};
      for (const m of line.matchAll(/([a-zA-Z0-9-]+)="([^"]*)"/g)) attrs[m[1].toLowerCase()] = m[2];
      const comma = line.lastIndexOf(',');
      cur = { title: comma >= 0 ? line.slice(comma + 1).trim() : 'Sin nombre', attrs, probeHeaders: {} };
    } else if (cur && line.startsWith('#EXTVLCOPT:')) {
      const opt = line.slice(11).trim();
      const eq = opt.indexOf('=');
      if (eq > 0) {
        const k = opt.slice(0, eq).trim().toLowerCase();
        const v = opt.slice(eq + 1).trim();
        if (k === 'http-user-agent' && v) cur.probeHeaders.userAgent = v;
        else if ((k === 'http-referrer' || k === 'http-referer') && v) cur.probeHeaders.referer = v;
      }
    } else if (line.startsWith('#')) {
      continue;
    } else if (cur) {
      out.push({ ...cur, url: line });
      cur = null;
    }
  }
  return out;
}

const VOD_EXT_RE = /\.(mp4|mkv|avi|m4v|mov|webm|flv)(\?|$)/i;
const LIVE_247_RE = /\b24\s*\/\s*7\b|\b24\s*hs?\b|\b24\s*horas\b|\ben\s+vivo\b|\blive\s+tv\b|\btv\s+en\s+vivo\b|\bcanal(?:es)?\s+(?:de\s+)?(?:cine|pel[ií]culas?|series?)\b/i;
const SERIES_GROUP_RE = /\b(series?|temporadas?|novelas?|telenovelas?|doramas?|k-?dramas?|animes?|miniseries?|docuseries?)\b/i;
const MOVIE_GROUP_RE = /\b(pel[ií]culas?|movies?|vod|estrenos?|cine\s+vod|films?|box\s*office|taquilla)\b/i;
const TV_GROUP_GUARD_RE = /\b(24\s*\/\s*7|24\s*hs?|tv|canales?|live|cable)\b/i;

export function seriesInfo(title) {
  const raw = String(title ?? '').trim();
  const cleanName = (s) => s.replace(/[\s._:\-|]+$/, '').trim();
  // S01E02 / S1 E2 / S01.E02
  let m = raw.match(/^(.*?)[\s._\-|]*S(\d{1,2})[\s._\-]*E(\d{1,3})\b/i);
  if (m && cleanName(m[1])) return { series: cleanName(m[1]), season: Number(m[2]), episode: Number(m[3]) };
  // 1x02 / 01X12
  m = raw.match(/^(.*?)[\s._\-|]+(\d{1,2})[xX](\d{1,3})\b/);
  if (m && cleanName(m[1])) return { series: cleanName(m[1]), season: Number(m[2]), episode: Number(m[3]) };
  // T01 E02 / T1 Cap 3 / Temporada 1 Episodio 2 / Temp 2 Cap. 5
  m = raw.match(/^(.*?)[\s._\-|]*(?:temporada|temp\.?|t)\s*(\d{1,2})[\s._\-|]*(?:episodio|ep\.?|cap[ií]tulo|cap\.?|e)\s*(\d{1,3})\b/i);
  if (m && cleanName(m[1])) return { series: cleanName(m[1]), season: Number(m[2]), episode: Number(m[3]) };
  // Cap 12 / Episodio 5 (sin temporada explícita -> temporada 1)
  m = raw.match(/^(.*?)[\s._\-|]+(?:episodio|cap[ií]tulo|cap\.?)\s*(\d{1,3})\b/i);
  if (m && cleanName(m[1])) return { series: cleanName(m[1]), season: 1, episode: Number(m[2]) };
  return null;
}

/** Clasificador inteligente de entradas M3U mixtas (respeta canales 24/7 en TV en vivo). */
export function guessType(entry, fallback = 'live') {
  const attrs = entry.attrs ?? {};
  const t = String(attrs.type ?? '').toLowerCase();
  if (VALID_TYPES.includes(t)) return t;

  const url = String(entry.url ?? '');
  const title = String(entry.title ?? '');
  const group = String(attrs['group-title'] ?? '');
  const hasVodExt = VOD_EXT_RE.test(url);
  const is247 = LIVE_247_RE.test(`${group} ${title}`);
  const isSeriesUrl = /\/series\//i.test(url);
  const isMovieUrl = /\/(?:movie|movies|vod|peliculas|film)\//i.test(url);
  const isLiveUrl = /\/live\//i.test(url);
  const hasEpisode = Boolean(seriesInfo(title));

  // 1. Episodios explícitos o ruta /series/ (excepto canal 24/7 sin archivo VOD)
  if ((isSeriesUrl || hasEpisode) && !(is247 && !hasVodExt && !hasEpisode)) return 'series';

  // 2. Protección de canales 24/7 / 24hs en vivo (ej. "Cine 24/7" .m3u8 queda en TV en vivo)
  if (is247 && !hasVodExt && !isMovieUrl) return 'live';

  // 3. Rutas o extensiones de archivos VOD (.mp4, .mkv, /movie/, /vod/)
  if (isMovieUrl || hasVodExt) {
    if (SERIES_GROUP_RE.test(group) && !TV_GROUP_GUARD_RE.test(group)) return 'series';
    return fallback === 'series' ? 'series' : 'movie';
  }

  // 4. Ruta explícita /live/
  if (isLiveUrl) return 'live';

  // 5. Palabras clave del group-title cuando la URL no trae extensión/ruta estándar
  if (group) {
    if (SERIES_GROUP_RE.test(group) && !TV_GROUP_GUARD_RE.test(group)) return 'series';
    if (MOVIE_GROUP_RE.test(group) && !TV_GROUP_GUARD_RE.test(group)) return 'movie';
  }

  return VALID_TYPES.includes(fallback) ? fallback : 'live';
}

function normText(s) {
  return String(s ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function itemSig(type, title, meta = null) {
  const rawKey = `${type}|raw|${normText(title)}`;
  if (type === 'series') {
    const auto = seriesInfo(title) ?? {};
    const sName = normText(meta?.series || auto.series || cleanTitleForSearch(title).query || title);
    const season = meta?.season ?? auto.season ?? null;
    const episode = meta?.episode ?? auto.episode ?? null;
    const smartKey = season && episode ? `series|ep|${sName}|s${season}e${episode}` : `series|t|${sName}`;
    return { rawKey, smartKey, year: null };
  }
  if (type === 'movie') {
    const cleaned = cleanTitleForSearch(title);
    const base = normText(cleaned.query || title);
    const year = String(meta?.year || cleaned.year || '').trim() || null;
    return { rawKey, smartKey: `movie|t|${base}`, year };
  }
  return { rawKey, smartKey: `live|t|${normText(title)}`, year: null };
}

class DuplicateIndex {
  constructor() {
    this.byUrl = new Map();
    this.byRaw = new Map();
    this.bySmart = new Map(); // smartKey -> Array<{ item, year }>
  }
  add(row) {
    if (row.source_url) this.byUrl.set(row.source_url, row);
    const sig = itemSig(row.type, row.title, row.metadata);
    if (!this.byRaw.has(sig.rawKey)) this.byRaw.set(sig.rawKey, row);
    if (!this.bySmart.has(sig.smartKey)) this.bySmart.set(sig.smartKey, []);
    this.bySmart.get(sig.smartKey).push({ item: row, year: sig.year });
  }
  find(type, title, sourceUrl = null, meta = null) {
    if (sourceUrl && this.byUrl.has(sourceUrl)) return { match: this.byUrl.get(sourceUrl), reason: 'url' };
    const sig = itemSig(type, title, meta);
    if (this.byRaw.has(sig.rawKey)) return { match: this.byRaw.get(sig.rawKey), reason: 'title' };
    const candidates = this.bySmart.get(sig.smartKey);
    if (candidates?.length) {
      for (const cand of candidates) {
        // Para películas: si ambos tienen año explícito y son distintos (ej. remake 1994 vs 2019), no es duplicado
        if (type === 'movie' && sig.year && cand.year && sig.year !== cand.year) continue;
        return { match: cand.item, reason: 'title' };
      }
    }
    return null;
  }
}

async function buildDuplicateIndex(db, type = null) {
  const idx = new DuplicateIndex();
  const r = type
    ? await db.query(
      `select i.id, i.type, i.title, i.source_url, i.metadata, i.category_id, c.name as category_name
         from catalog_items i left join catalog_categories c on c.id=i.category_id
        where i.type=$1`, [type])
    : await db.query(
      `select i.id, i.type, i.title, i.source_url, i.metadata, i.category_id, c.name as category_name
         from catalog_items i left join catalog_categories c on c.id=i.category_id`);
  for (const row of r.rows) idx.add(row);
  return idx;
}

/** Verifica si ya existe un canal, película o capítulo igual en el catálogo. */
export async function checkCatalogDuplicate({ type = 'live', title = '', sourceUrl = '', metadata = null } = {}) {
  if (!VALID_TYPES.includes(type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');
  const t = String(title ?? '').trim();
  const u = String(sourceUrl ?? '').trim();
  if (!t && !u) return { exists: false };
  if (u) {
    const byUrl = await q(
      `select i.id, i.type, i.title, i.category_id, c.name as category_name
         from catalog_items i left join catalog_categories c on c.id=i.category_id
        where i.source_url=$1`, [u]);
    if (byUrl.rowCount) {
      const m = byUrl.rows[0];
      return {
        exists: true,
        reason: 'url',
        existing: { id: m.id, type: m.type, title: m.title, categoryId: m.category_id, categoryName: m.category_name ?? null },
      };
    }
  }
  if (!t) return { exists: false };
  const idx = await buildDuplicateIndex({ query: q }, type);
  const found = idx.find(type, t, null, metadata);
  if (!found) return { exists: false };
  return {
    exists: true,
    reason: found.reason,
    existing: {
      id: found.match.id,
      type: found.match.type,
      title: found.match.title,
      categoryId: found.match.category_id,
      categoryName: found.match.category_name ?? null,
    },
  };
}

/** Construye cláusula WHERE compartida para listar, mover, actualizar o eliminar en lote. */
function buildItemFilterWhere(filter = {}, { alias = 'i', startParam = 1 } = {}) {
  const p = alias ? `${alias}.` : '';
  const where = [];
  const params = [];
  const push = (v) => { params.push(v); return `$${startParam + params.length - 1}`; };

  if (filter.search && String(filter.search).trim()) {
    const ph = push(`%${String(filter.search).trim().toLowerCase()}%`);
    where.push(`lower(${p}title) like ${ph}`);
  }
  if (filter.categoryId) {
    const ph = push(filter.categoryId);
    where.push(`${p}category_id=${ph}`);
  }
  if (filter.type) {
    if (!VALID_TYPES.includes(filter.type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');
    const ph = push(filter.type);
    where.push(`${p}type=${ph}`);
  }
  const status = String(filter.status ?? '').trim();
  if (status) {
    if (status === 'active') where.push(`not ${p}hidden`);
    else if (status === 'hidden') where.push(`${p}hidden`);
    else if (status === 'featured') where.push(`${p}featured`);
    else if (status === 'no_tmdb') {
      where.push(`${p}type in ('movie','series') and (${p}logo_url is null or ${p}logo_url='' or coalesce(${p}metadata->>'overview','')='')`);
    } else {
      throw new HttpError(400, 'invalid_status', 'status: active, hidden, featured o no_tmdb');
    }
  }
  return { whereSql: where.length ? `where ${where.join(' and ')}` : '', params };
}

/** Lista contenidos del catálogo con paginación real y filtros por sección, categoría, búsqueda y estado. */
export async function listCatalogItems({ search = '', categoryId = '', type = '', status = '', limit = null, offset = 0 } = {}) {
  const { whereSql, params } = buildItemFilterWhere({ search, categoryId, type, status }, { alias: 'i', startParam: 1 });
  const defaultLimit = categoryId ? 2000 : 500;
  const effLimit = Math.min(Math.max(Number(limit) || defaultLimit, 1), 2000);
  const effOffset = Math.max(Number(offset) || 0, 0);
  try {
    const countRes = await q(`select count(*)::int as total from catalog_items i ${whereSql}`, params);
    const total = countRes.rows[0]?.total ?? 0;
    const rowsRes = await q(
      `select i.*, c.name as category_name
         from catalog_items i left join catalog_categories c on c.id=i.category_id
        ${whereSql} order by i.sort_order, i.title limit $${params.length + 1} offset $${params.length + 2}`,
      [...params, effLimit, effOffset],
    );
    return { items: rowsRes.rows, total, limit: effLimit, offset: effOffset };
  } catch (err) {
    if (err.code === '22P02') return { items: [], total: 0, limit: effLimit, offset: effOffset };
    throw err;
  }
}

async function applyReplaceScope(db, seen, { preFixedCat, forceCategory, strictType, effectiveDefault, touchedTypes }) {
  if (preFixedCat && forceCategory) {
    const h = await db.query(
      'update catalog_items set hidden=true, updated_at=now() where category_id=$2 and not (id = any($1::uuid[])) and not hidden',
      [seen, preFixedCat.id],
    );
    return h.rowCount;
  }
  if (strictType) {
    const h = await db.query(
      'update catalog_items set hidden=true, updated_at=now() where type=$2 and not (id = any($1::uuid[])) and not hidden',
      [seen, effectiveDefault],
    );
    return h.rowCount;
  }
  const types = [...touchedTypes];
  if (!types.length) return 0;
  const h = await db.query(
    'update catalog_items set hidden=true, updated_at=now() where type = any($2::text[]) and not (id = any($1::uuid[])) and not hidden',
    [seen, types],
  );
  return h.rowCount;
}

async function upsertCatalogBatch(c, batch, { preFixedCat, forceCategory, fallbackCatName, catIds, dupIdx, seen, onInserted, onUpdated }) {
  for (const { idx, e, attrs, type, meta } of batch) {
    let cid;
    if (preFixedCat && (forceCategory || !attrs['group-title'])) {
      if (preFixedCat.type === type) {
        cid = preFixedCat.id;
        catIds.set(`${type}|${preFixedCat.name}`, preFixedCat.id);
      }
    }
    if (!cid) {
      const catName = (forceCategory && fallbackCatName ? fallbackCatName : (attrs['group-title'] || fallbackCatName || 'General')).slice(0, 120);
      const ck = `${type}|${catName}`;
      if (!catIds.has(ck)) {
        const r = await c.query(
          `insert into catalog_categories (name, type, sort_order) values ($1,$2,(select coalesce(max(sort_order),0)+1 from catalog_categories))
           on conflict (name, type) do update set name=excluded.name returning id`, [catName, type]);
        catIds.set(ck, r.rows[0].id);
      }
      cid = catIds.get(ck);
    }
    const title = String(e.title ?? 'Sin nombre').slice(0, 300);
    const r = await c.query(
      `insert into catalog_items (category_id, type, title, logo_url, source_url, tvg_id, sort_order, metadata)
       values ($1,$2,$3,$4,$5,$6,$7,$8)
       on conflict (source_url) do update set category_id=excluded.category_id, type=excluded.type, title=excluded.title,
           logo_url=coalesce(excluded.logo_url, catalog_items.logo_url), tvg_id=excluded.tvg_id,
           metadata=catalog_items.metadata || excluded.metadata, updated_at=now()
       returning (xmax = 0) as inserted, id`,
      [cid, type, title, attrs['tvg-logo'] || null, e.url, attrs['tvg-id'] || null, idx, JSON.stringify(meta)]);
    if (r.rows[0].inserted) onInserted(type); else onUpdated(type);
    seen.push(r.rows[0].id);
    if (dupIdx) dupIdx.add({ id: r.rows[0].id, type, title, source_url: e.url, metadata: meta });
  }
}

/**
 * Pipeline compartido de importación (usado por M3U y por Xtream Codes).
 * - defaultType: 'auto' (clasifica TV/Películas/Series automáticamente) | 'live' | 'movie' | 'series'.
 * - verifyOnline + verifyScope ('all' | 'live') + verifySpeed ('fast' | 'strict'):
 *   verifica enlaces con flujo continuo de workers (sin frenar por tandas fijas) y guarda por bloques.
 * - Listas grandes (> 800 sin verificador o > 40 con verificador) corren en segundo plano con progreso en vivo.
 */
export async function importCatalogEntries(entries, {
  mode = 'merge', defaultType = 'live', source = 'm3u', asyncMode = 'auto',
  strictType = undefined, skipDuplicates = false, verifyOnline = false,
  verifyScope = 'all', verifySpeed = 'fast',
  categoryId = null, categoryName = null, forceCategory = false,
} = {}) {
  if (!['merge', 'replace'].includes(mode)) throw new HttpError(400, 'invalid_mode', "mode: 'merge' o 'replace'");
  if (!['auto', 'live', 'movie', 'series'].includes(defaultType)) throw new HttpError(400, 'invalid_type', 'defaultType: auto, live, movie o series');
  if (!['all', 'live'].includes(verifyScope)) throw new HttpError(400, 'invalid_verify_scope', 'verifyScope: all o live');
  if (!['fast', 'strict'].includes(verifySpeed)) throw new HttpError(400, 'invalid_verify_speed', 'verifySpeed: fast o strict');
  if (!Array.isArray(entries) || !entries.length) throw new HttpError(400, 'empty_m3u', 'La lista no tiene canales válidos');

  const isAutoMode = defaultType === 'auto';
  const effectiveDefault = isAutoMode ? 'live' : defaultType;
  const effectiveStrict = strictType !== undefined ? Boolean(strictType) : !isAutoMode;

  // Validar categoría fija antes de iniciar cualquier trabajo en segundo plano
  let preFixedCat = null;
  if (categoryId) {
    let cr;
    try { cr = await q('select id, name, type from catalog_categories where id=$1', [categoryId]); }
    catch (err) { if (err.code === '22P02') throw new HttpError(404, 'category_not_found', 'Categoría no encontrada'); throw err; }
    if (!cr.rowCount) throw new HttpError(404, 'category_not_found', 'Categoría no encontrada');
    preFixedCat = cr.rows[0];
  }
  const fallbackCatName = String(categoryName ?? '').trim().slice(0, 120) || null;

  // Pre-clasificar entradas una sola vez y calcular qué URLs requieren verificación online
  const prepared = [];
  const headersByUrl = new Map();
  const preDup = verifyOnline && skipDuplicates ? await buildDuplicateIndex({ query: q }) : null;
  const seenUrlsToCheck = new Set();
  const urlsToCheck = [];

  for (let idx = 0; idx < entries.length; idx++) {
    const e = entries[idx];
    const attrs = e.attrs ?? {};
    const type = preFixedCat && forceCategory
      ? preFixedCat.type
      : (effectiveStrict ? effectiveDefault : guessType({ ...e, attrs }, effectiveDefault));
    const baseMeta = e.metadata && typeof e.metadata === 'object' ? e.metadata : {};
    const meta = type === 'series' ? { ...(seriesInfo(e.title) ?? {}), ...baseMeta } : baseMeta;
    const needsOnlineCheck = verifyOnline && (verifyScope === 'all' || type === 'live');

    if (e.probeHeaders && (e.probeHeaders.userAgent || e.probeHeaders.referer) && !headersByUrl.has(e.url)) {
      headersByUrl.set(e.url, e.probeHeaders);
    }
    prepared.push({ idx, e, attrs, type, meta, needsOnlineCheck });

    if (needsOnlineCheck) {
      if (preDup && preDup.find(type, e.title, e.url, meta)) continue;
      if (!seenUrlsToCheck.has(e.url)) {
        seenUrlsToCheck.add(e.url);
        urlsToCheck.push(e.url);
      }
    }
  }

  const runAsync = asyncMode === 'async'
    || (asyncMode === 'auto' && ((verifyOnline && urlsToCheck.length > SYNC_ONLINE_LIMIT) || (!verifyOnline && prepared.length > SYNC_BULK_LIMIT)));

  if (runAsync) {
    const job = startImportJob({
      kind: 'import',
      source,
      defaultType: isAutoMode ? 'auto' : effectiveDefault,
      verifySpeed,
      verifyScope,
      entries: prepared.length,
      toCheck: urlsToCheck.length,
      runner: async (j) => {
        const dupIdx = skipDuplicates ? await buildDuplicateIndex({ query: q }) : null;
        const catIds = new Map();
        const seen = [];
        const touchedTypes = new Set();
        const insertedByType = { live: 0, movie: 0, series: 0 };

        const recordInserted = (t) => { j.inserted++; j.byType[t] = (j.byType[t] || 0) + 1; insertedByType[t]++; };
        const recordUpdated = (t) => { j.updated++; j.byType[t] = (j.byType[t] || 0) + 1; };

        let writeBuffer = [];
        let flushChain = Promise.resolve();
        const scheduleFlush = (minBatch = 40) => {
          if (writeBuffer.length < minBatch) return;
          const batch = writeBuffer;
          writeBuffer = [];
          flushChain = flushChain.then(async () => {
            if (!batch.length) return;
            await tx((c) => upsertCatalogBatch(c, batch, {
              preFixedCat, forceCategory, fallbackCatName, catIds, dupIdx, seen,
              onInserted: recordInserted,
              onUpdated: recordUpdated,
            }));
            j.processed += batch.length;
            j.categories = catIds.size;
            j.updatedAt = new Date().toISOString();
          });
        };

        const directItems = [];
        const entriesByUrl = new Map();
        const uniqueCheckUrls = [];
        const queuedKeys = new Set(); // evita duplicados internos concurrentes antes del flush

        for (const item of prepared) {
          touchedTypes.add(item.type);
          if (dupIdx) {
            const dup = dupIdx.find(item.type, item.e.title, item.e.url, item.meta);
            if (dup) {
              j.skipped++;
              j.processed++;
              if (dup.match?.id) seen.push(dup.match.id);
              continue;
            }
          }
          if (!item.needsOnlineCheck) {
            directItems.push(item);
          } else {
            if (!entriesByUrl.has(item.e.url)) {
              entriesByUrl.set(item.e.url, []);
              uniqueCheckUrls.push(item.e.url);
            }
            entriesByUrl.get(item.e.url).push(item);
          }
        }
        j.toCheck = uniqueCheckUrls.length;

        // 1. Guardar primero las entradas que no requieren chequeo online (ej. VOD cuando verifyScope='live' o import masivo sin verificar)
        for (let i = 0; i < directItems.length; i += 150) {
          if (j.cancelRequested) break;
          const slice = directItems.slice(i, i + 150);
          const toInsert = [];
          for (const item of slice) {
            if (dupIdx) {
              const sig = itemSig(item.type, item.e.title, item.meta);
              const dup = dupIdx.find(item.type, item.e.title, item.e.url, item.meta);
              if (dup || queuedKeys.has(item.e.url) || queuedKeys.has(sig.smartKey)) {
                j.skipped++;
                j.processed++;
                if (dup?.match?.id) seen.push(dup.match.id);
                continue;
              }
              queuedKeys.add(item.e.url);
              queuedKeys.add(sig.smartKey);
            }
            toInsert.push(item);
          }
          if (toInsert.length) {
            writeBuffer.push(...toInsert);
            scheduleFlush(1);
            await flushChain;
          }
          await new Promise((r) => setImmediate(r));
        }

        // 2. Flujo continuo de verificación online + guardado en lotes sin frenar cada 25 enlaces
        if (uniqueCheckUrls.length && !j.cancelRequested) {
          j.phase = 'checking';
          await checkStreamsBatch(uniqueCheckUrls, {
            speed: verifySpeed,
            headersByUrl,
            shouldStop: () => j.cancelRequested,
            onProgress: (url, probe) => {
              j.checked++;
              j.updatedAt = new Date().toISOString();
              const list = entriesByUrl.get(url) || [];
              for (const item of list) {
                if (!probe?.online) {
                  const reason = probe?.reason || 'Offline';
                  j.offline++;
                  j.processed++;
                  j.offlineReasons[reason] = (j.offlineReasons[reason] || 0) + 1;
                  if (j.offlineSamples.length < 30) {
                    j.offlineSamples.push({ title: String(item.e.title ?? '').slice(0, 120), reason });
                  }
                  continue;
                }
                if (dupIdx) {
                  const sig = itemSig(item.type, item.e.title, item.meta);
                  const dup = dupIdx.find(item.type, item.e.title, item.e.url, item.meta);
                  if (dup || queuedKeys.has(item.e.url) || queuedKeys.has(sig.smartKey)) {
                    j.skipped++;
                    j.processed++;
                    if (dup?.match?.id) seen.push(dup.match.id);
                    continue;
                  }
                  queuedKeys.add(item.e.url);
                  queuedKeys.add(sig.smartKey);
                }
                writeBuffer.push(item);
              }
              scheduleFlush(40);
            },
          });
        }

        scheduleFlush(1);
        await flushChain;

        if (mode === 'replace' && !j.cancelRequested) {
          j.hidden = await applyReplaceScope({ query: q }, seen, {
            preFixedCat, forceCategory, strictType: effectiveStrict, effectiveDefault, touchedTypes,
          });
        }
        if (insertedByType.movie > 0) scheduleAutoEnrichBatch('movie');
        if (insertedByType.series > 0) scheduleAutoEnrichBatch('series');
      },
    });
    return { async: true, job };
  }

  // Modo rápido sincrónico (listas chicas)
  const onlineMap = verifyOnline && urlsToCheck.length
    ? await checkStreamsBatch(urlsToCheck, { speed: verifySpeed, headersByUrl })
    : (verifyOnline ? new Map() : null);

  const insertedByType = { live: 0, movie: 0, series: 0 };
  const byType = { live: 0, movie: 0, series: 0 };
  const res = await tx(async (c) => {
    const dupIdx = skipDuplicates ? await buildDuplicateIndex(c) : null;
    const catIds = new Map();
    let inserted = 0, updated = 0, skipped = 0, offline = 0;
    const offlineSamples = [];
    const offlineReasons = {};
    const seen = [];
    const touchedTypes = new Set();
    const toSave = [];

    for (const item of prepared) {
      touchedTypes.add(item.type);
      if (dupIdx) {
        const dup = dupIdx.find(item.type, item.e.title, item.e.url, item.meta);
        if (dup) {
          skipped++;
          if (dup.match?.id) seen.push(dup.match.id);
          continue;
        }
      }
      if (onlineMap && item.needsOnlineCheck) {
        const probe = onlineMap.get(item.e.url);
        if (!probe?.online) {
          const reason = probe?.reason || 'Offline';
          offline++;
          offlineReasons[reason] = (offlineReasons[reason] || 0) + 1;
          if (offlineSamples.length < 30) offlineSamples.push({ title: String(item.e.title ?? '').slice(0, 120), reason });
          continue;
        }
      }
      // Para skipDuplicates dentro del mismo lote sincrónico, insertar de a uno actualizando dupIdx
      await upsertCatalogBatch(c, [item], {
        preFixedCat, forceCategory, fallbackCatName, catIds, dupIdx, seen,
        onInserted: (t) => { inserted++; insertedByType[t]++; byType[t]++; },
        onUpdated: (t) => { updated++; byType[t]++; },
      });
    }
    void toSave;

    let hidden = 0;
    if (mode === 'replace') {
      hidden = await applyReplaceScope(c, seen, {
        preFixedCat, forceCategory, strictType: effectiveStrict, effectiveDefault, touchedTypes,
      });
    }
    return {
      entries: entries.length, inserted, updated, skipped, offline,
      onlineChecked: onlineMap ? onlineMap.size : 0, offlineSamples, offlineReasons, hidden,
      categories: catIds.size, byType,
    };
  });

  if (insertedByType.movie > 0) scheduleAutoEnrichBatch('movie');
  if (insertedByType.series > 0) scheduleAutoEnrichBatch('series');
  return res;
}

async function downloadM3UFromUrl(m3uUrl) {
  let parsed;
  try { parsed = new URL(String(m3uUrl ?? '').trim()); } catch {
    throw new HttpError(400, 'invalid_m3u_url', 'La URL de la lista M3U es inválida');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(400, 'invalid_m3u_url', 'La URL de la lista debe empezar con http:// o https://');
  }
  if (isBlockedHost(parsed.hostname)) {
    throw new HttpError(400, 'blocked_m3u_url', 'Dirección local no permitida para descargar listas');
  }
  const doFetch = (ua) => fetch(parsed.toString(), {
    headers: { 'user-agent': ua, accept: '*/*' },
    redirect: 'follow',
    signal: AbortSignal.timeout(60000),
  });
  let res;
  try {
    res = await doFetch(UA_PRIMARY);
    if ([401, 403, 406].includes(res.status)) {
      res.body?.cancel?.().catch(() => {});
      res = await doFetch(UA_FALLBACK);
    }
  } catch (err) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    throw new HttpError(502, 'm3u_fetch_failed', isTimeout ? 'El servidor tardó demasiado en entregar la lista M3U' : 'No se pudo conectar al servidor de la lista M3U');
  }
  if (!res.ok) throw new HttpError(502, 'm3u_fetch_failed', `No se pudo descargar la lista (HTTP ${res.status})`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_M3U_BYTES) {
    res.body?.cancel?.().catch(() => {});
    throw new HttpError(413, 'm3u_too_large', 'La lista remota supera el máximo permitido (50 MB)');
  }
  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_M3U_BYTES) {
    throw new HttpError(413, 'm3u_too_large', 'La lista remota supera el máximo permitido (50 MB)');
  }
  return text;
}

/**
 * Importa una lista (texto M3U o URL) y actualiza el catálogo central.
 */
export async function importM3U({
  m3uText, m3uUrl, mode = 'merge', defaultType = 'live', asyncMode = 'auto',
  strictType = undefined, skipDuplicates = false, verifyOnline = false,
  verifyScope = 'all', verifySpeed = 'fast',
  categoryId = null, categoryName = null, forceCategory = false,
}) {
  if (!['merge', 'replace'].includes(mode)) throw new HttpError(400, 'invalid_mode', "mode: 'merge' o 'replace'");
  if (!['auto', 'live', 'movie', 'series'].includes(defaultType)) throw new HttpError(400, 'invalid_type', 'defaultType: auto, live, movie o series');
  let text = m3uText;
  if (!text && m3uUrl) text = await downloadM3UFromUrl(m3uUrl);
  const entries = parseM3U(text);
  if (!entries.length) throw new HttpError(400, 'empty_m3u', 'La lista no tiene canales válidos');
  return importCatalogEntries(entries, {
    mode, defaultType, source: 'm3u', asyncMode, strictType, skipDuplicates,
    verifyOnline, verifyScope, verifySpeed, categoryId, categoryName, forceCategory,
  });
}

function validateHttpUrl(raw, code, msg) {
  const u = String(raw ?? '').trim();
  let parsed;
  try { parsed = new URL(u); } catch { throw new HttpError(400, code, msg); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new HttpError(400, code, msg);
  return u;
}

function cleanMetadata(type, title, rawMeta) {
  if (!rawMeta || typeof rawMeta !== 'object' || Array.isArray(rawMeta)) {
    return type === 'series' ? (seriesInfo(title) ?? {}) : {};
  }
  const meta = { ...rawMeta };
  if (type === 'series') {
    const auto = seriesInfo(title) ?? {};
    const series = String(meta.series ?? auto.series ?? '').trim();
    if (series) meta.series = series.slice(0, 200); else delete meta.series;
    if (meta.season !== undefined && meta.season !== null && meta.season !== '') {
      const s = Number(meta.season);
      if (!Number.isInteger(s) || s < 1 || s > 999) throw new HttpError(400, 'invalid_season', 'La temporada debe ser un número entero mayor a 0');
      meta.season = s;
    } else if (auto.season) meta.season = auto.season; else delete meta.season;
    if (meta.episode !== undefined && meta.episode !== null && meta.episode !== '') {
      const e = Number(meta.episode);
      if (!Number.isInteger(e) || e < 1 || e > 9999) throw new HttpError(400, 'invalid_episode', 'El episodio debe ser un número entero mayor a 0');
      meta.episode = e;
    } else if (auto.episode) meta.episode = auto.episode; else delete meta.episode;
  }
  if (type === 'movie' || type === 'series') {
    if (meta.year !== undefined && meta.year !== null && String(meta.year).trim() !== '') {
      meta.year = String(meta.year).trim().slice(0, 10);
    } else delete meta.year;
    if (meta.overview !== undefined && meta.overview !== null && String(meta.overview).trim() !== '') {
      meta.overview = String(meta.overview).trim().slice(0, 1200);
    } else delete meta.overview;
    if (Array.isArray(meta.cast)) {
      const c = meta.cast.map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 12);
      if (c.length) meta.cast = c; else delete meta.cast;
    } else if (typeof meta.cast === 'string') {
      const c = meta.cast.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 12);
      if (c.length) meta.cast = c; else delete meta.cast;
    } else delete meta.cast;
  }
  return meta;
}

async function resolveCategory(c, { categoryId, categoryName, type }) {
  if (categoryId) {
    let r;
    try { r = await c.query('select id from catalog_categories where id=$1', [categoryId]); }
    catch (err) { if (err.code === '22P02') throw new HttpError(404, 'category_not_found', 'Categoría no encontrada'); throw err; }
    if (!r.rowCount) throw new HttpError(404, 'category_not_found', 'Categoría no encontrada');
    return r.rows[0].id;
  }
  const name = String(categoryName ?? 'General').trim().slice(0, 120) || 'General';
  const r = await c.query(
    `insert into catalog_categories (name, type, sort_order) values ($1,$2,(select coalesce(max(sort_order),0)+1 from catalog_categories))
     on conflict (name, type) do update set name=excluded.name returning id`, [name, type]);
  return r.rows[0].id;
}

/** Agrega un canal, película o capítulo individualmente desde el panel. */
export async function createCatalogItem(body = {}) {
  const type = body.type ?? 'live';
  if (!VALID_TYPES.includes(type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');
  const title = String(body.title ?? '').trim().slice(0, 300);
  if (!title) throw new HttpError(400, 'title_required', 'Ingresá el nombre del canal o contenido');
  const sourceUrl = validateHttpUrl(body.sourceUrl, 'invalid_source_url', 'La URL del stream debe empezar con http:// o https://');
  const logoUrl = body.logoUrl && String(body.logoUrl).trim()
    ? validateHttpUrl(body.logoUrl, 'invalid_logo_url', 'La URL del logo debe empezar con http:// o https://')
    : null;
  const tvgId = body.tvgId && String(body.tvgId).trim() ? String(body.tvgId).trim().slice(0, 120) : null;
  const featured = Boolean(body.featured);
  const hidden = Boolean(body.hidden);
  const metadata = cleanMetadata(type, title, body.metadata);

  let sortOrder = null;
  if (body.sortOrder !== undefined && body.sortOrder !== null && body.sortOrder !== '') {
    const n = Number(body.sortOrder);
    if (!Number.isInteger(n)) throw new HttpError(400, 'invalid_sort_order', 'El orden debe ser un número entero');
    sortOrder = n;
  }

  const skipDuplicates = Boolean(body.skipDuplicates);
  const verifyOnline = Boolean(body.verifyOnline);

  // Verificación de duplicados en UNA sola pasada liviana (primero por índice source_url, luego por tipo)
  if (skipDuplicates) {
    const dupCheck = await checkCatalogDuplicate({ type, title, sourceUrl, metadata });
    if (dupCheck.exists) {
      return {
        skipped: true,
        duplicate: true,
        reason: dupCheck.reason,
        existing: {
          id: dupCheck.existing.id,
          type: dupCheck.existing.type,
          title: dupCheck.existing.title,
          category_id: dupCheck.existing.categoryId,
          category_name: dupCheck.existing.categoryName,
        },
      };
    }
  }

  let onlineCheck = null;
  if (verifyOnline) {
    onlineCheck = await checkStreamOnline(sourceUrl, { speed: 'strict' });
    if (!onlineCheck.online) {
      throw new HttpError(
        422,
        'stream_offline',
        `El stream no está online (${onlineCheck.reason}). No se agregó al catálogo.`,
        { check: onlineCheck },
      );
    }
  }

  return tx(async (c) => {
    const dup = await c.query(
      `select i.id, i.type, i.title, i.category_id, c.name as category_name
         from catalog_items i left join catalog_categories c on c.id=i.category_id
        where i.source_url=$1`, [sourceUrl]);
    if (dup.rowCount) {
      if (skipDuplicates) {
        const m = dup.rows[0];
        return { skipped: true, duplicate: true, reason: 'url', existing: m };
      }
      throw new HttpError(409, 'source_url_taken', 'Ya existe un contenido con esa URL de origen');
    }
    const categoryId = await resolveCategory(c, { categoryId: body.categoryId || null, categoryName: body.categoryName, type });
    const order = sortOrder ?? (await c.query('select coalesce(max(sort_order),-1)+1 as next from catalog_items where category_id=$1', [categoryId])).rows[0].next;
    try {
      const r = await c.query(
        `insert into catalog_items (category_id, type, title, logo_url, source_url, tvg_id, featured, hidden, sort_order, metadata)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
        [categoryId, type, title, logoUrl, sourceUrl, tvgId, featured, hidden, order, JSON.stringify(metadata)]);
      const cat = (await c.query('select name from catalog_categories where id=$1', [categoryId])).rows[0];
      return { ...r.rows[0], category_name: cat?.name ?? null, ...(onlineCheck ? { onlineCheck } : {}) };
    } catch (err) {
      if (err.code === '23505') throw new HttpError(409, 'source_url_taken', 'Ya existe un contenido con esa URL de origen');
      throw err;
    }
  }).then((created) => {
    if (!created.skipped && (type === 'movie' || type === 'series') && (!created.logo_url || !created.metadata?.overview)) {
      scheduleAutoEnrich(created.id);
    }
    return created;
  });
}

/** Verifica si uno o varios streams (por URL o por IDs ya cargados) están online. */
export async function checkCatalogOnline(body = {}) {
  if (body.itemId) {
    let r;
    try { r = await q('select id, title, type, source_url from catalog_items where id=$1', [body.itemId]); }
    catch (err) { if (err.code === '22P02') throw new HttpError(404, 'item_not_found', 'Contenido no encontrado'); throw err; }
    const row = r.rows[0];
    if (!row) throw new HttpError(404, 'item_not_found', 'Contenido no encontrado');
    const check = await checkStreamOnline(row.source_url, { speed: 'strict' });
    return { itemId: row.id, title: row.title, type: row.type, ...check };
  }
  if (Array.isArray(body.itemIds)) {
    const ids = [...new Set(body.itemIds.map((x) => String(x ?? '').trim()).filter(Boolean))].slice(0, 50);
    if (!ids.length) throw new HttpError(400, 'items_required', 'Elegí al menos un canal para probar');
    let r;
    try { r = await q('select id, title, type, source_url from catalog_items where id = any($1::uuid[])', [ids]); }
    catch (err) { if (err.code === '22P02') throw new HttpError(400, 'invalid_id', 'Identificador inválido'); throw err; }
    const map = await checkStreamsBatch(r.rows.map((x) => x.source_url), { speed: 'fast' });
    let online = 0, offline = 0;
    const results = r.rows.map((x) => {
      const chk = map.get(x.source_url) || { online: false, reason: 'Sin respuesta' };
      if (chk.online) online++; else offline++;
      return { itemId: x.id, title: x.title, type: x.type, ...chk };
    });
    return { checked: results.length, online, offline, results };
  }
  if (Array.isArray(body.urls)) {
    const urls = body.urls.map((u) => String(u ?? '').trim()).filter(Boolean).slice(0, 50);
    if (!urls.length) throw new HttpError(400, 'urls_required', 'Indicá al menos una URL para verificar');
    const map = await checkStreamsBatch(urls, { speed: 'fast' });
    return { results: urls.map((u) => ({ url: u, ...map.get(u) })) };
  }
  const sourceUrl = validateHttpUrl(body.sourceUrl, 'invalid_source_url', 'La URL del stream debe empezar con http:// o https://');
  const check = await checkStreamOnline(sourceUrl, { speed: 'strict' });
  return { sourceUrl, ...check };
}

/** Escanea contenidos ya cargados en segundo plano y oculta o elimina los caídos. */
export async function scanCatalogOffline({
  type = null, categoryId = null, action = 'hide', verifySpeed = 'fast', includeHidden = false,
} = {}) {
  if (type && !VALID_TYPES.includes(type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');
  if (!['hide', 'delete', 'report'].includes(action)) throw new HttpError(400, 'invalid_action', 'action: hide, delete o report');
  if (!['fast', 'strict'].includes(verifySpeed)) throw new HttpError(400, 'invalid_verify_speed', 'verifySpeed: fast o strict');

  const { whereSql, params } = buildItemFilterWhere({
    type: type || '',
    categoryId: categoryId || '',
    status: includeHidden ? '' : 'active',
  }, { alias: 'i', startParam: 1 });

  let rows;
  try {
    rows = (await q(`select i.id, i.title, i.type, i.source_url, i.hidden from catalog_items i ${whereSql} order by i.type, i.sort_order`, params)).rows;
  } catch (err) {
    if (err.code === '22P02') throw new HttpError(404, 'category_not_found', 'Categoría no encontrada');
    throw err;
  }
  if (!rows.length) {
    throw new HttpError(400, 'nothing_to_scan', 'No hay contenidos para analizar con el filtro elegido');
  }

  const itemsByUrl = new Map();
  const uniqueUrls = [];
  for (const r of rows) {
    if (!itemsByUrl.has(r.source_url)) {
      itemsByUrl.set(r.source_url, []);
      uniqueUrls.push(r.source_url);
    }
    itemsByUrl.get(r.source_url).push(r);
  }

  const job = startImportJob({
    kind: 'scan',
    source: 'catalog',
    defaultType: type || 'auto',
    action,
    verifySpeed,
    entries: rows.length,
    toCheck: uniqueUrls.length,
    runner: async (j) => {
      let offlineIds = [];
      let flushChain = Promise.resolve();

      const flushOffline = (minBatch = 30) => {
        if (action === 'report' || offlineIds.length < minBatch) return;
        const batch = offlineIds;
        offlineIds = [];
        flushChain = flushChain.then(async () => {
          if (!batch.length) return;
          if (action === 'hide') {
            const r = await q('update catalog_items set hidden=true, updated_at=now() where id = any($1::uuid[]) and not hidden', [batch]);
            j.hidden += r.rowCount;
          } else if (action === 'delete') {
            const r = await q('delete from catalog_items where id = any($1::uuid[])', [batch]);
            j.deleted += r.rowCount;
          }
          j.updatedAt = new Date().toISOString();
        });
      };

      await checkStreamsBatch(uniqueUrls, {
        speed: verifySpeed,
        shouldStop: () => j.cancelRequested,
        onProgress: (url, probe) => {
          j.checked++;
          j.updatedAt = new Date().toISOString();
          const list = itemsByUrl.get(url) || [];
          for (const item of list) {
            j.processed++;
            if (probe?.online) {
              j.online++;
            } else {
              const reason = probe?.reason || 'Offline';
              j.offline++;
              j.byType[item.type] = (j.byType[item.type] || 0) + 1;
              j.offlineReasons[reason] = (j.offlineReasons[reason] || 0) + 1;
              if (j.offlineSamples.length < 30) {
                j.offlineSamples.push({ title: String(item.title ?? '').slice(0, 120), reason });
              }
              if (action !== 'report') offlineIds.push(item.id);
            }
          }
          flushOffline(30);
        },
      });

      flushOffline(1);
      await flushChain;
    },
  });

  return { async: true, job };
}

/** Edita un canal o contenido individual (compatible con toggles parciales como { hidden: true }). */
export async function updateCatalogItem(id, body = {}) {
  return tx(async (c) => {
    let cur;
    try { cur = (await c.query('select * from catalog_items where id=$1 for update', [id])).rows[0]; }
    catch (err) { if (err.code === '22P02') throw new HttpError(404, 'item_not_found', 'Contenido no encontrado'); throw err; }
    if (!cur) throw new HttpError(404, 'item_not_found', 'Contenido no encontrado');

    const type = body.type !== undefined ? body.type : cur.type;
    if (!VALID_TYPES.includes(type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');

    const sets = [];
    const params = [];
    const add = (col, val) => { params.push(val); sets.push(`${col}=$${params.length}`); };

    let nextTitle = cur.title;
    if (body.title !== undefined) {
      const t = String(body.title ?? '').trim().slice(0, 300);
      if (!t) throw new HttpError(400, 'title_required', 'El nombre no puede quedar vacío');
      nextTitle = t;
      add('title', t);
    }
    if (body.type !== undefined) add('type', type);
    if (body.logoUrl !== undefined) {
      const l = body.logoUrl && String(body.logoUrl).trim()
        ? validateHttpUrl(body.logoUrl, 'invalid_logo_url', 'La URL del logo debe empezar con http:// o https://')
        : null;
      add('logo_url', l);
    }
    if (body.tvgId !== undefined) {
      add('tvg_id', body.tvgId && String(body.tvgId).trim() ? String(body.tvgId).trim().slice(0, 120) : null);
    }
    if (body.sourceUrl !== undefined) {
      const u = validateHttpUrl(body.sourceUrl, 'invalid_source_url', 'La URL del stream debe empezar con http:// o https://');
      if (u !== cur.source_url) {
        const dup = await c.query('select id from catalog_items where source_url=$1 and id<>$2', [u, id]);
        if (dup.rowCount) throw new HttpError(409, 'source_url_taken', 'Ya existe otro contenido con esa URL de origen');
      }
      add('source_url', u);
    }
    if (body.categoryId !== undefined || body.categoryName !== undefined) {
      const cid = await resolveCategory(c, { categoryId: body.categoryId || null, categoryName: body.categoryName, type });
      add('category_id', cid);
    } else if (body.type !== undefined && body.type !== cur.type) {
      const prevCat = cur.category_id ? (await c.query('select name from catalog_categories where id=$1', [cur.category_id])).rows[0] : null;
      const cid = await resolveCategory(c, { categoryId: null, categoryName: prevCat?.name ?? 'General', type });
      add('category_id', cid);
    }
    if (body.featured !== undefined) add('featured', Boolean(body.featured));
    if (body.hidden !== undefined) add('hidden', Boolean(body.hidden));
    if (body.sortOrder !== undefined) {
      const n = Number(body.sortOrder);
      if (!Number.isInteger(n)) throw new HttpError(400, 'invalid_sort_order', 'El orden debe ser un número entero');
      add('sort_order', n);
    }
    if (body.metadata !== undefined) {
      const merged = cleanMetadata(type, nextTitle, { ...(cur.metadata ?? {}), ...(body.metadata ?? {}) });
      add('metadata', JSON.stringify(merged));
    }

    if (!sets.length) return cur;
    params.push(id);
    try {
      const r = await c.query(`update catalog_items set ${sets.join(', ')}, updated_at=now() where id=$${params.length} returning *`, params);
      const item = r.rows[0];
      const cat = item.category_id ? (await c.query('select name from catalog_categories where id=$1', [item.category_id])).rows[0] : null;
      return { ...item, category_name: cat?.name ?? null };
    } catch (err) {
      if (err.code === '23505') throw new HttpError(409, 'source_url_taken', 'Ya existe otro contenido con esa URL de origen');
      throw err;
    }
  });
}

/** Actualiza estado (mantenimiento / destacado) en lote por IDs o por filtro activo. */
export async function bulkUpdateCatalogItems(body = {}) {
  const ids = Array.isArray(body.itemIds) ? [...new Set(body.itemIds.map((x) => String(x ?? '').trim()).filter(Boolean))] : [];
  const filter = body.filter && typeof body.filter === 'object' ? body.filter : null;
  if (!ids.length && !filter) throw new HttpError(400, 'items_required', 'Elegí al menos un contenido');
  if (ids.length > 5000) throw new HttpError(400, 'too_many_items', 'Máximo 5000 contenidos por selección manual');

  const sets = [];
  const params = [];
  if (body.hidden !== undefined) { params.push(Boolean(body.hidden)); sets.push(`hidden=$${params.length}`); }
  if (body.featured !== undefined) { params.push(Boolean(body.featured)); sets.push(`featured=$${params.length}`); }
  if (!sets.length) throw new HttpError(400, 'nothing_to_update', 'Indicá qué estado actualizar (hidden o featured)');

  try {
    let r;
    if (ids.length) {
      params.push(ids);
      r = await q(`update catalog_items set ${sets.join(', ')}, updated_at=now() where id = any($${params.length}::uuid[])`, params);
    } else {
      const built = buildItemFilterWhere(filter, { alias: '', startParam: params.length + 1 });
      r = await q(`update catalog_items set ${sets.join(', ')}, updated_at=now() ${built.whereSql}`, [...params, ...built.params]);
    }
    return { updated: r.rowCount };
  } catch (err) {
    if (err.code === '22P02') throw new HttpError(400, 'invalid_id', 'Algún identificador es inválido');
    throw err;
  }
}

/** Elimina contenidos en lote por IDs seleccionados o por filtro activo. */
export async function bulkDeleteCatalogItems(body = {}) {
  const ids = Array.isArray(body.itemIds) ? [...new Set(body.itemIds.map((x) => String(x ?? '').trim()).filter(Boolean))] : [];
  const filter = body.filter && typeof body.filter === 'object' ? body.filter : null;
  if (!ids.length && !filter) throw new HttpError(400, 'items_required', 'Elegí al menos un contenido para eliminar');
  if (ids.length > 5000) throw new HttpError(400, 'too_many_items', 'Máximo 5000 contenidos por selección manual');

  try {
    let r;
    if (ids.length) {
      r = await q('delete from catalog_items where id = any($1::uuid[])', [ids]);
    } else {
      const built = buildItemFilterWhere(filter, { alias: '', startParam: 1 });
      r = await q(`delete from catalog_items ${built.whereSql}`, built.params);
    }
    return { deleted: true, deletedItems: r.rowCount };
  } catch (err) {
    if (err.code === '22P02') throw new HttpError(400, 'invalid_id', 'Algún identificador es inválido');
    throw err;
  }
}

/** Elimina definitivamente un canal o contenido individual (también limpia favoritos y progreso por cascada). */
export async function deleteCatalogItem(id) {
  let r;
  try { r = await q('delete from catalog_items where id=$1 returning id, title, category_id', [id]); }
  catch (err) { if (err.code === '22P02') throw new HttpError(404, 'item_not_found', 'Contenido no encontrado'); throw err; }
  if (!r.rowCount) throw new HttpError(404, 'item_not_found', 'Contenido no encontrado');
  return { deleted: true, id: r.rows[0].id, title: r.rows[0].title, categoryId: r.rows[0].category_id };
}

/** Actualiza nombre, orden o visibilidad de una categoría con validaciones claras. */
export async function updateCatalogCategory(id, body = {}) {
  const sets = [];
  const params = [];
  const add = (col, val) => { params.push(val); sets.push(`${col}=$${params.length}`); };

  if (body.name !== undefined) {
    const name = String(body.name ?? '').trim().slice(0, 120);
    if (!name) throw new HttpError(400, 'name_required', 'El nombre de la categoría no puede quedar vacío');
    add('name', name);
  }
  if (body.sortOrder !== undefined) {
    const n = Number(body.sortOrder);
    if (!Number.isInteger(n)) throw new HttpError(400, 'invalid_sort_order', 'El orden debe ser un número entero');
    add('sort_order', n);
  }
  if (body.hidden !== undefined) add('hidden', Boolean(body.hidden));
  if (!sets.length) throw new HttpError(400, 'nothing_to_update', 'Nada para actualizar');

  params.push(id);
  try {
    const r = await q(`update catalog_categories set ${sets.join(', ')} where id=$${params.length} returning *`, params);
    if (!r.rowCount) throw new HttpError(404, 'category_not_found', 'Categoría no encontrada');
    return r.rows[0];
  } catch (err) {
    if (err.code === '22P02') throw new HttpError(404, 'category_not_found', 'Categoría no encontrada');
    if (err.code === '23505') throw new HttpError(409, 'category_exists', 'Ya existe otra categoría con ese nombre en la misma sección');
    throw err;
  }
}

/** Fusiona una categoría en otra: mueve todos sus contenidos y elimina la categoría origen. */
export async function mergeCatalogCategories(sourceId, targetCategoryId) {
  if (!targetCategoryId) throw new HttpError(400, 'target_required', 'Elegí la categoría destino');
  if (String(sourceId) === String(targetCategoryId)) throw new HttpError(400, 'same_category', 'La categoría destino debe ser distinta a la origen');

  return tx(async (c) => {
    let src, dst;
    try {
      src = (await c.query('select id, name, type from catalog_categories where id=$1 for update', [sourceId])).rows[0];
      dst = (await c.query('select id, name, type from catalog_categories where id=$1 for update', [targetCategoryId])).rows[0];
    } catch (err) {
      if (err.code === '22P02') throw new HttpError(404, 'category_not_found', 'Categoría no encontrada');
      throw err;
    }
    if (!src) throw new HttpError(404, 'category_not_found', 'Categoría origen no encontrada');
    if (!dst) throw new HttpError(404, 'category_not_found', 'Categoría destino no encontrada');

    const moved = await c.query(
      'update catalog_items set category_id=$1, type=$2, updated_at=now() where category_id=$3 returning id, title, metadata',
      [dst.id, dst.type, src.id],
    );
    if (dst.type === 'series') {
      for (const row of moved.rows) {
        if (!row.metadata?.series) {
          const info = seriesInfo(row.title);
          if (info) await c.query('update catalog_items set metadata = metadata || $1::jsonb where id=$2', [JSON.stringify(info), row.id]);
        }
      }
    }
    await c.query('delete from catalog_categories where id=$1', [src.id]);
    return { merged: true, moved: moved.rowCount, sourceName: src.name, targetCategoryId: dst.id, targetCategoryName: dst.name, type: dst.type };
  });
}

/** Elimina una categoría y todos los canales/contenidos que contiene. */
export async function deleteCatalogCategory(id) {
  return tx(async (c) => {
    let cat;
    try { cat = (await c.query('select id, name, type from catalog_categories where id=$1', [id])).rows[0]; }
    catch (err) { if (err.code === '22P02') throw new HttpError(404, 'category_not_found', 'Categoría no encontrada'); throw err; }
    if (!cat) throw new HttpError(404, 'category_not_found', 'Categoría no encontrada');
    const delItems = await c.query('delete from catalog_items where category_id=$1', [id]);
    await c.query('delete from catalog_categories where id=$1', [id]);
    return { deleted: true, id: cat.id, name: cat.name, type: cat.type, deletedItems: delItems.rowCount };
  });
}

/** Elimina todos los canales/contenidos (opcionalmente filtrado por tipo o categoría, y opcionalmente también las categorías). */
export async function clearCatalogItems({ type = null, categoryId = null, includeCategories = false } = {}) {
  if (type && !VALID_TYPES.includes(type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');
  return tx(async (c) => {
    let delItems;
    let delCats = { rowCount: 0 };
    if (categoryId) {
      try { delItems = await c.query('delete from catalog_items where category_id=$1', [categoryId]); }
      catch (err) { if (err.code === '22P02') throw new HttpError(404, 'category_not_found', 'Categoría no encontrada'); throw err; }
      if (includeCategories) delCats = await c.query('delete from catalog_categories where id=$1', [categoryId]);
    } else if (type) {
      delItems = await c.query('delete from catalog_items where type=$1', [type]);
      if (includeCategories) delCats = await c.query('delete from catalog_categories where type=$1', [type]);
    } else {
      delItems = await c.query('delete from catalog_items');
      if (includeCategories) delCats = await c.query('delete from catalog_categories');
    }
    return { deleted: true, deletedItems: delItems.rowCount, deletedCategories: delCats.rowCount };
  });
}

/** Crea una categoría manualmente (TV en vivo, Películas o Series). */
export async function createCatalogCategory(body = {}) {
  const type = body.type ?? 'live';
  if (!VALID_TYPES.includes(type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');
  const name = String(body.name ?? '').trim().slice(0, 120);
  if (!name) throw new HttpError(400, 'name_required', 'Ingresá el nombre de la categoría');
  let sortOrder = null;
  if (body.sortOrder !== undefined && body.sortOrder !== null && body.sortOrder !== '') {
    const n = Number(body.sortOrder);
    if (!Number.isInteger(n)) throw new HttpError(400, 'invalid_sort_order', 'El orden debe ser un número entero');
    sortOrder = n;
  }
  const hidden = Boolean(body.hidden);
  try {
    const r = await q(
      `insert into catalog_categories (name, type, sort_order, hidden)
       values ($1, $2, coalesce($3, (select coalesce(max(sort_order),0)+1 from catalog_categories)), $4)
       returning *`,
      [name, type, sortOrder, hidden]);
    return { ...r.rows[0], items: 0 };
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'category_exists', `Ya existe la categoría "${name}" en esa sección`);
    throw err;
  }
}

/** Mueve uno, varios o todos los canales/contenidos filtrados a otra categoría (existente o nueva), actualizando su tipo. */
export async function moveCatalogItems(body = {}) {
  const ids = Array.isArray(body.itemIds) ? [...new Set(body.itemIds.map((x) => String(x ?? '').trim()).filter(Boolean))] : [];
  const filter = body.filter && typeof body.filter === 'object' ? body.filter : null;
  if (!ids.length && !filter) throw new HttpError(400, 'items_required', 'Elegí al menos un canal para mover');
  if (ids.length > 5000) throw new HttpError(400, 'too_many_items', 'Máximo 5000 canales por selección manual');
  if (filter?.type && !VALID_TYPES.includes(filter.type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');

  return tx(async (c) => {
    let target;
    if (body.categoryId) {
      let r;
      try { r = await c.query('select id, name, type from catalog_categories where id=$1', [body.categoryId]); }
      catch (err) { if (err.code === '22P02') throw new HttpError(404, 'category_not_found', 'Categoría destino no encontrada'); throw err; }
      if (!r.rowCount) throw new HttpError(404, 'category_not_found', 'Categoría destino no encontrada');
      target = r.rows[0];
    } else {
      const type = body.type ?? 'live';
      if (!VALID_TYPES.includes(type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');
      const name = String(body.categoryName ?? '').trim().slice(0, 120);
      if (!name) throw new HttpError(400, 'name_required', 'Elegí una categoría destino o escribí un nombre nuevo');
      const r = await c.query(
        `insert into catalog_categories (name, type, sort_order)
         values ($1,$2,(select coalesce(max(sort_order),0)+1 from catalog_categories))
         on conflict (name, type) do update set name=excluded.name returning id, name, type`,
        [name, type]);
      target = r.rows[0];
    }

    let moved;
    try {
      if (ids.length) {
        moved = await c.query(
          `update catalog_items set category_id=$1, type=$2, updated_at=now()
            where id = any($3::uuid[]) returning id, title, metadata`,
          [target.id, target.type, ids]);
      } else {
        const built = buildItemFilterWhere(filter, { alias: '', startParam: 3 });
        moved = await c.query(
          `update catalog_items set category_id=$1, type=$2, updated_at=now()
            ${built.whereSql} returning id, title, metadata`,
          [target.id, target.type, ...built.params]);
      }
    } catch (err) {
      if (err.code === '22P02') throw new HttpError(400, 'invalid_id', 'Algún identificador de canal o categoría es inválido');
      throw err;
    }

    if (target.type === 'series') {
      for (const row of moved.rows) {
        if (!row.metadata?.series) {
          const info = seriesInfo(row.title);
          if (info) await c.query('update catalog_items set metadata = metadata || $1::jsonb where id=$2', [JSON.stringify(info), row.id]);
        }
      }
    }
    return { moved: moved.rowCount, categoryId: target.id, categoryName: target.name, type: target.type };
  });
}

// Catálogo para la app: SOLO nombres, logos y categorías. Nunca source_url.
// Separación estricta: i.type = c.type para que TV, Películas y Series nunca se mezclen.
export async function clientCatalog(type) {
  if (type && !['live', 'movie', 'series'].includes(type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');
  const params = [];
  let where = 'not c.hidden and not i.hidden and i.type = c.type';
  if (type) { params.push(type); where += ` and i.type=$1 and c.type=$1`; }
  const r = await q(
    `select c.id as category_id, c.name as category, c.type as category_type, c.sort_order as cat_order,
            i.id, i.type, i.title, i.logo_url, i.tvg_id, i.featured, i.metadata
       from catalog_items i join catalog_categories c on c.id=i.category_id
      where ${where} order by c.sort_order, c.name, i.sort_order, i.title`, params);
  const cats = new Map();
  for (const row of r.rows) {
    if (!cats.has(row.category_id)) cats.set(row.category_id, { id: row.category_id, name: row.category, type: row.category_type, items: [] });
    cats.get(row.category_id).items.push({ id: row.id, type: row.type, title: row.title, logo: row.logo_url, tvgId: row.tvg_id, featured: row.featured, metadata: row.metadata });
  }
  const categories = [...cats.values()];
  if (type === 'series') {
    // Agrupa episodios: serie -> temporadas -> episodios
    for (const cat of categories) {
      const series = new Map();
      for (const it of cat.items) {
        const name = it.metadata?.series ?? it.title;
        if (!series.has(name)) {
          series.set(name, {
            title: name,
            logo: it.logo,
            overview: it.metadata?.overview ?? null,
            cast: Array.isArray(it.metadata?.cast) ? it.metadata.cast : [],
            year: it.metadata?.year ?? null,
            rating: it.metadata?.rating ?? null,
            genres: Array.isArray(it.metadata?.genres) ? it.metadata.genres : [],
            seasons: {},
          });
        }
        const s = series.get(name);
        if (!s.logo && it.logo) s.logo = it.logo;
        if (!s.overview && it.metadata?.overview) s.overview = it.metadata.overview;
        if (!s.cast.length && Array.isArray(it.metadata?.cast)) s.cast = it.metadata.cast;
        if (!s.year && it.metadata?.year) s.year = it.metadata.year;
        if (!s.rating && it.metadata?.rating) s.rating = it.metadata.rating;
        if (!s.genres.length && Array.isArray(it.metadata?.genres)) s.genres = it.metadata.genres;
        const season = it.metadata?.season ?? 1;
        (s.seasons[season] ??= []).push({ id: it.id, title: it.title, episode: it.metadata?.episode ?? null });
      }
      cat.series = [...series.values()].map((s) => ({
        ...s,
        seasons: Object.entries(s.seasons).sort((a, b) => a[0] - b[0]).map(([n, eps]) => ({ season: Number(n), episodes: eps.sort((a, b) => (a.episode ?? 0) - (b.episode ?? 0)) })),
      }));
      delete cat.items;
    }
  }
  return categories;
}

export async function getPlayableItem(itemId) {
  const r = await q(
    `select i.* from catalog_items i left join catalog_categories c on c.id=i.category_id
      where i.id=$1 and not i.hidden and not coalesce(c.hidden,false)`, [itemId]);
  if (!r.rowCount) throw new HttpError(404, 'item_unavailable', 'Contenido no disponible o en mantenimiento');
  return r.rows[0];
}

/**
 * Formato del stream para que la app elija el reproductor (sin exponer la URL de origen).
 * hls = .m3u8 · mpegts = .ts / Xtream live · mp4 = archivos (mp4, mkv, webm...) · unknown = probar HLS y luego nativo
 */
export function streamFormat(item) {
  let path = '';
  try { path = new URL(item.source_url).pathname.toLowerCase(); } catch { path = String(item.source_url ?? '').toLowerCase().split('?')[0]; }
  if (path.endsWith('.m3u8') || path.endsWith('.m3u')) return 'hls';
  if (path.endsWith('.ts') || path.endsWith('.mts')) return 'mpegts';
  if (/\.(mp4|m4v|mkv|webm|mov|avi)$/.test(path)) return 'mp4';
  if (item.type === 'live' && /\/live\//.test(path)) return 'mpegts';
  return 'unknown';
}

/**
 * Punto único para resolver la URL real. Si usás una CDN con token (Bunny, Cloudflare Stream, etc.)
 * firmá acá la URL para que caduque junto con el ticket.
 */
export function resolveStreamUrl(item /*, { expiresAt } */) {
  return item.source_url;
}
