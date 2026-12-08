import { q, tx } from '../db.js';
import { HttpError } from '../errors.js';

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
      cur = { title: comma >= 0 ? line.slice(comma + 1).trim() : 'Sin nombre', attrs };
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

/**
 * Importa una lista (texto M3U o URL) y actualiza el catálogo central.
 *  mode 'merge'  : agrega nuevos y actualiza existentes (por URL de origen)
 *  mode 'replace': además OCULTA lo que ya no está en la lista (no borra progreso ni favoritos)
 */
export async function importM3U({ m3uText, m3uUrl, mode = 'merge', defaultType = 'live' }) {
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

  return tx(async (c) => {
    const catIds = new Map();
    let inserted = 0, updated = 0;
    const seen = [];
    for (const [i, e] of entries.entries()) {
      const type = guessType(e, defaultType);
      const catName = (e.attrs['group-title'] || 'General').slice(0, 120);
      const ck = `${type}|${catName}`;
      if (!catIds.has(ck)) {
        const r = await c.query(
          `insert into catalog_categories (name, type, sort_order) values ($1,$2,(select coalesce(max(sort_order),0)+1 from catalog_categories))
           on conflict (name, type) do update set name=excluded.name returning id`, [catName, type]);
        catIds.set(ck, r.rows[0].id);
      }
      const meta = type === 'series' ? (seriesInfo(e.title) ?? {}) : {};
      const r = await c.query(
        `insert into catalog_items (category_id, type, title, logo_url, source_url, tvg_id, sort_order, metadata)
         values ($1,$2,$3,$4,$5,$6,$7,$8)
         on conflict (source_url) do update set category_id=excluded.category_id, type=excluded.type, title=excluded.title,
             logo_url=coalesce(excluded.logo_url, catalog_items.logo_url), tvg_id=excluded.tvg_id,
             metadata=catalog_items.metadata || excluded.metadata, updated_at=now()
         returning (xmax = 0) as inserted, id`,
        [catIds.get(ck), type, e.title.slice(0, 300), e.attrs['tvg-logo'] || null, e.url, e.attrs['tvg-id'] || null, i, JSON.stringify(meta)]);
      if (r.rows[0].inserted) inserted++; else updated++;
      seen.push(r.rows[0].id);
    }
    let hidden = 0;
    if (mode === 'replace') {
      const h = await c.query('update catalog_items set hidden=true, updated_at=now() where not (id = any($1::uuid[])) and not hidden', [seen]);
      hidden = h.rowCount;
    }
    return { entries: entries.length, inserted, updated, hidden, categories: catIds.size };
  });
}

// Catálogo para la app: SOLO nombres, logos y categorías. Nunca source_url.
export async function clientCatalog(type) {
  if (type && !['live', 'movie', 'series'].includes(type)) throw new HttpError(400, 'invalid_type', 'type: live, movie o series');
  const params = [];
  let where = 'not c.hidden and not i.hidden';
  if (type) { params.push(type); where += ` and i.type=$1`; }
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
        if (!series.has(name)) series.set(name, { title: name, logo: it.logo, seasons: {} });
        const s = series.get(name);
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
