import { q, tx } from '../db.js';
import { HttpError } from '../errors.js';
import { cleanTitleForSearch, scheduleAutoEnrich, scheduleAutoEnrichBatch } from './tmdb.js';
import { checkStreamOnline, checkStreamsBatch } from './streamCheck.js';
import { startImportJob } from './importJobs.js';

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

function guessType(entry, fallback) {
  const t = (entry.attrs['type'] ?? '').toLowerCase();
  if (['live', 'movie', 'series'].includes(t)) return t;
  if (/\/series\//i.test(entry.url)) return 'series';
  if (/\/movie\//i.test(entry.url) || /\.(mp4|mkv|avi)(\?|$)/i.test(entry.url)) return fallback === 'series' ? 'series' : 'movie';
  return fallback;
}

function seriesInfo(title) {
  const m = title.match(/^(.*?)[\s._-]*S(\d{1,2})\s*E(\d{1,3})/i);
  return m ? { series: m[1].trim(), season: Number(m[2]), episode: Number(m[3]) } : null;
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
  const idx = await buildDuplicateIndex({ query: q }, u ? null : type);
  const found = idx.find(type, t, u || null, metadata);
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

const SYNC_ONLINE_LIMIT = 40;
const CHUNK_SIZE = 25;

/**
 * Pipeline compartido de importación (usado por M3U y por Xtream Codes).
 * Cada entrada acepta: { title, url, attrs?: { 'group-title', 'tvg-logo', 'tvg-id', type }, metadata?: object, probeHeaders?: object }.
 * Si verifyOnline=true y hay más de 40 enlaces nuevos, corre automáticamente en segundo plano por tandas
 * de 25 sin límite de cantidad y con progreso en vivo (evita timeout de Cloudflare y protege la netbook).
 */
export async function importCatalogEntries(entries, {
  mode = 'merge', defaultType = 'live', source = 'm3u', asyncMode = 'auto',
  strictType = true, skipDuplicates = false, verifyOnline = false, categoryId = null, categoryName = null, forceCategory = false,
} = {}) {
  if (!['merge', 'replace'].includes(mode)) throw new HttpError(400, 'invalid_mode', "mode: 'merge' o 'replace'");
  if (!['live', 'movie', 'series'].includes(defaultType)) throw new HttpError(400, 'invalid_type', 'defaultType: live, movie o series');
  if (!Array.isArray(entries) || !entries.length) throw new HttpError(400, 'empty_m3u', 'La lista no tiene canales válidos');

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

  // Calcular cuántos enlaces únicos nuevos requieren verificación online (y recolectar headers opcionales)
  let urlsToCheck = [];
  const headersByUrl = new Map();
  if (verifyOnline) {
    const preDup = skipDuplicates ? await buildDuplicateIndex({ query: q }) : null;
    const seenUrls = new Set();
    for (const e of entries) {
      if (e.probeHeaders && (e.probeHeaders.userAgent || e.probeHeaders.referer) && !headersByUrl.has(e.url)) {
        headersByUrl.set(e.url, e.probeHeaders);
      }
      const attrs = e.attrs ?? {};
      const type = preFixedCat && forceCategory ? preFixedCat.type : (strictType ? defaultType : guessType({ ...e, attrs }, defaultType));
      const baseMeta = e.metadata && typeof e.metadata === 'object' ? e.metadata : {};
      const meta = type === 'series' ? { ...(seriesInfo(e.title) ?? {}), ...baseMeta } : baseMeta;
      if (preDup && preDup.find(type, e.title, e.url, meta)) continue;
      if (seenUrls.has(e.url)) continue;
      seenUrls.add(e.url);
      urlsToCheck.push(e.url);
    }
  }

  // Modo en segundo plano para listas medianas/grandes con verificación online (sin tope de 500)
  const runAsync = verifyOnline && (asyncMode === 'async' || (asyncMode === 'auto' && urlsToCheck.length > SYNC_ONLINE_LIMIT));
  if (runAsync) {
    const workEntries = entries;
    const job = startImportJob({
      source,
      defaultType,
      entries: workEntries.length,
      toCheck: urlsToCheck.length,
      runner: async (j) => {
        const dupIdx = skipDuplicates ? await buildDuplicateIndex({ query: q }) : null;
        const catIds = new Map();
        const probedUrls = new Map();
        const seen = [];

        for (let start = 0; start < workEntries.length; start += CHUNK_SIZE) {
          if (j.cancelRequested) break;
          const slice = workEntries.slice(start, start + CHUNK_SIZE);
          const pending = [];
          const chunkUrls = [];
          const chunkUrlSet = new Set();

          for (let offset = 0; offset < slice.length; offset++) {
            const idx = start + offset;
            const e = slice[offset];
            const attrs = e.attrs ?? {};
            const type = preFixedCat && forceCategory ? preFixedCat.type : (strictType ? defaultType : guessType({ ...e, attrs }, defaultType));
            const baseMeta = e.metadata && typeof e.metadata === 'object' ? e.metadata : {};
            const meta = type === 'series' ? { ...(seriesInfo(e.title) ?? {}), ...baseMeta } : baseMeta;
            if (dupIdx) {
              const dup = dupIdx.find(type, e.title, e.url, meta);
              if (dup) {
                j.skipped++;
                j.processed++;
                if (dup.match?.id) seen.push(dup.match.id);
                continue;
              }
            }
            pending.push({ idx, e, attrs, type, meta });
            if (!probedUrls.has(e.url) && !chunkUrlSet.has(e.url)) {
              chunkUrlSet.add(e.url);
              chunkUrls.push(e.url);
            }
          }

          if (chunkUrls.length && !j.cancelRequested) {
            const resMap = await checkStreamsBatch(chunkUrls, {
              concurrency: 12,
              headersByUrl,
              onProgress: () => {
                j.checked++;
                j.updatedAt = new Date().toISOString();
              },
              shouldStop: () => j.cancelRequested,
            });
            for (const [u, r] of resMap.entries()) probedUrls.set(u, r);
          }

          if (j.cancelRequested) break;

          const toSave = [];
          for (const item of pending) {
            const probe = probedUrls.get(item.e.url);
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
            // Evitar duplicados internos dentro de la misma tanda
            if (dupIdx) {
              const dup = dupIdx.find(item.type, item.e.title, item.e.url, item.meta);
              if (dup) {
                j.skipped++;
                j.processed++;
                if (dup.match?.id) seen.push(dup.match.id);
                continue;
              }
            }
            toSave.push(item);
          }

          if (toSave.length) {
            await tx(async (c) => {
              for (const { idx, e, attrs, type, meta } of toSave) {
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
                if (r.rows[0].inserted) j.inserted++; else j.updated++;
                j.processed++;
                seen.push(r.rows[0].id);
                if (dupIdx) dupIdx.add({ id: r.rows[0].id, type, title, source_url: e.url, metadata: meta });
              }
            });
            j.categories = catIds.size;
          }
          j.updatedAt = new Date().toISOString();
          await new Promise((r) => setImmediate(r));
        }

        if (mode === 'replace' && !j.cancelRequested) {
          const h = await q('update catalog_items set hidden=true, updated_at=now() where not (id = any($1::uuid[])) and not hidden', [seen]);
          j.hidden = h.rowCount;
        }
        if ((defaultType === 'movie' || defaultType === 'series') && j.inserted > 0) {
          scheduleAutoEnrichBatch(defaultType);
        }
      },
    });
    return { async: true, job };
  }

  // Modo rápido sincrónico (sin verificación online o listas chicas <= 40 enlaces nuevos)
  const onlineMap = verifyOnline && urlsToCheck.length
    ? await checkStreamsBatch(urlsToCheck, { concurrency: 10, headersByUrl })
    : (verifyOnline ? new Map() : null);

  return tx(async (c) => {
    const fixedCat = preFixedCat;
    const dupIdx = skipDuplicates ? await buildDuplicateIndex(c) : null;
    const catIds = new Map();
    let inserted = 0, updated = 0, skipped = 0, offline = 0;
    const offlineSamples = [];
    const offlineReasons = {};
    const seen = [];
    for (const [i, e] of entries.entries()) {
      const attrs = e.attrs ?? {};
      const type = fixedCat && forceCategory ? fixedCat.type : (strictType ? defaultType : guessType({ ...e, attrs }, defaultType));
      const baseMeta = e.metadata && typeof e.metadata === 'object' ? e.metadata : {};
      const meta = type === 'series' ? { ...(seriesInfo(e.title) ?? {}), ...baseMeta } : baseMeta;
      if (dupIdx) {
        const dup = dupIdx.find(type, e.title, e.url, meta);
        if (dup) {
          skipped++;
          if (dup.match?.id) seen.push(dup.match.id);
          continue;
        }
      }
      if (onlineMap) {
        const probe = onlineMap.get(e.url);
        if (!probe?.online) {
          const reason = probe?.reason || 'Offline';
          offline++;
          offlineReasons[reason] = (offlineReasons[reason] || 0) + 1;
          if (offlineSamples.length < 30) offlineSamples.push({ title: String(e.title ?? '').slice(0, 120), reason });
          continue;
        }
      }
      let cid;
      if (fixedCat && (forceCategory || !attrs['group-title'])) {
        if (fixedCat.type === type) {
          cid = fixedCat.id;
          catIds.set(`${type}|${fixedCat.name}`, fixedCat.id);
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
      const r = await c.query(
        `insert into catalog_items (category_id, type, title, logo_url, source_url, tvg_id, sort_order, metadata)
         values ($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict (source_url) do update set category_id=excluded.category_id, type=excluded.type, title=excluded.title,
             logo_url=coalesce(excluded.logo_url, catalog_items.logo_url), tvg_id=excluded.tvg_id,
             metadata=catalog_items.metadata || excluded.metadata, updated_at=now()
         returning (xmax = 0) as inserted, id`,
        [cid, type, String(e.title ?? 'Sin nombre').slice(0, 300), attrs['tvg-logo'] || null, e.url, attrs['tvg-id'] || null, i, JSON.stringify(meta)]);
      if (r.rows[0].inserted) inserted++; else updated++;
      seen.push(r.rows[0].id);
      if (dupIdx) dupIdx.add({ id: r.rows[0].id, type, title: String(e.title ?? '').slice(0, 300), source_url: e.url, metadata: meta });
    }
    let hidden = 0;
    if (mode === 'replace') {
      const h = await c.query('update catalog_items set hidden=true, updated_at=now() where not (id = any($1::uuid[])) and not hidden', [seen]);
      hidden = h.rowCount;
    }
    return {
      entries: entries.length, inserted, updated, skipped, offline,
      onlineChecked: onlineMap ? onlineMap.size : 0, offlineSamples, offlineReasons, hidden, categories: catIds.size,
    };
  }).then((res) => {
    if ((defaultType === 'movie' || defaultType === 'series') && res.inserted > 0) scheduleAutoEnrichBatch(defaultType);
    return res;
  });
}

/**
 * Importa una lista (texto M3U o URL) y actualiza el catálogo central.
 *  mode 'merge'  : agrega nuevos y actualiza existentes (por URL de origen)
 *  mode 'replace': además OCULTA lo que ya no está en la lista (no borra progreso ni favoritos)
 *  strictType    : si true (por defecto), respeta estrictamente defaultType sin mezclar TV/Películas/Series
 *  skipDuplicates: si true, verifica por URL o título/capítulo y omite los que ya existen en el sistema
 *  verifyOnline  : si true, verifica cada enlace nuevo online antes de insertarlo y omite los caídos
 *  categoryId / categoryName + forceCategory: permite asignar o crear categoría al importar
 */
export async function importM3U({
  m3uText, m3uUrl, mode = 'merge', defaultType = 'live', asyncMode = 'auto',
  strictType = true, skipDuplicates = false, verifyOnline = false, categoryId = null, categoryName = null, forceCategory = false,
}) {
  if (!['merge', 'replace'].includes(mode)) throw new HttpError(400, 'invalid_mode', "mode: 'merge' o 'replace'");
  if (!['live', 'movie', 'series'].includes(defaultType)) throw new HttpError(400, 'invalid_type', 'defaultType: live, movie o series');
  let text = m3uText;
  if (!text && m3uUrl) {
    const res = await fetch(m3uUrl, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new HttpError(502, 'm3u_fetch_failed', `No se pudo descargar la lista (HTTP ${res.status})`);
    text = await res.text();
  }
  const entries = parseM3U(text);
  if (!entries.length) throw new HttpError(400, 'empty_m3u', 'La lista no tiene canales válidos');
  return importCatalogEntries(entries, { mode, defaultType, source: 'm3u', asyncMode, strictType, skipDuplicates, verifyOnline, categoryId, categoryName, forceCategory });
}

const VALID_TYPES = ['live', 'movie', 'series'];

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
    if (meta.year !== undefined) {
      const y = String(meta.year ?? '').trim();
      if (y) meta.year = y.slice(0, 10); else delete meta.year;
    }
    if (meta.overview !== undefined) {
      const ov = String(meta.overview ?? '').trim();
      if (ov) meta.overview = ov.slice(0, 1200); else delete meta.overview;
    }
    if (meta.cast !== undefined) {
      const arr = Array.isArray(meta.cast)
        ? meta.cast
        : String(meta.cast ?? '').split(',').map((x) => x.trim());
      const cleaned = arr.map((x) => String(x ?? '').trim()).filter(Boolean).slice(0, 10);
      if (cleaned.length) meta.cast = cleaned; else delete meta.cast;
    }
  }
  return meta;
}

async function resolveCategory(c, { categoryId, categoryName, type }) {
  if (categoryId) {
    let r;
    try { r = await c.query('select id, type from catalog_categories where id=$1', [categoryId]); }
    catch (err) { if (err.code === '22P02') throw new HttpError(404, 'category_not_found', 'Categoría no encontrada'); throw err; }
    if (!r.rowCount) throw new HttpError(404, 'category_not_found', 'Categoría no encontrada');
    if (r.rows[0].type !== type) throw new HttpError(400, 'category_type_mismatch', 'La categoría elegida no corresponde al tipo seleccionado');
    return r.rows[0].id;
  }
  const name = (String(categoryName ?? '').trim() || 'General').slice(0, 120);
  const r = await c.query(
    `insert into catalog_categories (name, type, sort_order)
     values ($1,$2,(select coalesce(max(sort_order),0)+1 from catalog_categories))
     on conflict (name, type) do update set name=excluded.name returning id`,
    [name, type]);
  return r.rows[0].id;
}

/** Agrega un canal, película o capítulo individual al catálogo central. */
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

  if (skipDuplicates) {
    const preIdx = await buildDuplicateIndex({ query: q });
    const preFound = preIdx.find(type, title, sourceUrl, metadata);
    if (preFound) {
      return {
        skipped: true,
        duplicate: true,
        reason: preFound.reason,
        existing: {
          id: preFound.match.id,
          type: preFound.match.type,
          title: preFound.match.title,
          category_id: preFound.match.category_id,
          category_name: preFound.match.category_name ?? null,
        },
      };
    }
  }

  let onlineCheck = null;
  if (verifyOnline) {
    onlineCheck = await checkStreamOnline(sourceUrl);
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
    if (skipDuplicates) {
      const idx = await buildDuplicateIndex(c);
      const found = idx.find(type, title, sourceUrl, metadata);
      if (found) {
        return {
          skipped: true,
          duplicate: true,
          reason: found.reason,
          existing: {
            id: found.match.id,
            type: found.match.type,
            title: found.match.title,
            category_id: found.match.category_id,
            category_name: found.match.category_name ?? null,
          },
        };
      }
    }
    const dup = await c.query('select id from catalog_items where source_url=$1', [sourceUrl]);
    if (dup.rowCount) throw new HttpError(409, 'source_url_taken', 'Ya existe un contenido con esa URL de origen');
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

/** Verifica si un stream (por URL o por ID de un contenido ya cargado) está online. */
export async function checkCatalogOnline(body = {}) {
  if (body.itemId) {
    let r;
    try { r = await q('select id, title, type, source_url from catalog_items where id=$1', [body.itemId]); }
    catch (err) { if (err.code === '22P02') throw new HttpError(404, 'item_not_found', 'Contenido no encontrado'); throw err; }
    const row = r.rows[0];
    if (!row) throw new HttpError(404, 'item_not_found', 'Contenido no encontrado');
    const check = await checkStreamOnline(row.source_url);
    return { itemId: row.id, title: row.title, type: row.type, ...check };
  }
  if (Array.isArray(body.urls)) {
    const urls = body.urls.map((u) => String(u ?? '').trim()).filter(Boolean).slice(0, 50);
    if (!urls.length) throw new HttpError(400, 'urls_required', 'Indicá al menos una URL para verificar');
    const map = await checkStreamsBatch(urls, { concurrency: 10 });
    return { results: urls.map((u) => ({ url: u, ...map.get(u) })) };
  }
  const sourceUrl = validateHttpUrl(body.sourceUrl, 'invalid_source_url', 'La URL del stream debe empezar con http:// o https://');
  const check = await checkStreamOnline(sourceUrl);
  return { sourceUrl, ...check };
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

/** Elimina definitivamente un canal o contenido individual (también limpia favoritos y progreso por cascada). */
export async function deleteCatalogItem(id) {
  let r;
  try { r = await q('delete from catalog_items where id=$1 returning id, title, category_id', [id]); }
  catch (err) { if (err.code === '22P02') throw new HttpError(404, 'item_not_found', 'Contenido no encontrado'); throw err; }
  if (!r.rowCount) throw new HttpError(404, 'item_not_found', 'Contenido no encontrado');
  return { deleted: true, id: r.rows[0].id, title: r.rows[0].title, categoryId: r.rows[0].category_id };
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
        const params = [target.id, target.type];
        const where = [];
        if (filter.categoryId) { params.push(filter.categoryId); where.push(`category_id=$${params.length}`); }
        if (filter.type) { params.push(filter.type); where.push(`type=$${params.length}`); }
        if (filter.search && String(filter.search).trim()) {
          params.push(`%${String(filter.search).trim().toLowerCase()}%`);
          where.push(`lower(title) like $${params.length}`);
        }
        const clause = where.length ? `where ${where.join(' and ')}` : '';
        moved = await c.query(
          `update catalog_items set category_id=$1, type=$2, updated_at=now()
            ${clause} returning id, title, metadata`,
          params);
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
