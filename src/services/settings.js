import { q } from '../db.js';
import { DEFAULT_WHATSAPP_TEMPLATE } from './ficha.js';

let cache = null;
let cachedAt = 0;

export async function getSettings(force = false) {
  if (!force && cache && Date.now() - cachedAt < 15000) return cache;
  const r = await q('select key, value from settings');
  const map = Object.fromEntries(r.rows.map((row) => [row.key, row.value]));
  if (typeof map.whatsapp_template !== 'string') map.whatsapp_template = '';
  if (typeof map.tmdb_api_key !== 'string') map.tmdb_api_key = '';
  map.default_whatsapp_template = DEFAULT_WHATSAPP_TEMPLATE;
  cache = map;
  cachedAt = Date.now();
  return cache;
}

const VALIDATORS = {
  brand_name: (v) => typeof v === 'string' && v.length > 0 && v.length <= 60,
  days_per_credit: (v) => Number.isInteger(v) && v >= 1 && v <= 366,
  credit_cost_by_screens: (v) => v && ['1', '2', '3'].every((k) => Number.isInteger(v[k]) && v[k] >= 1 && v[k] <= 10),
  demo_hours_allowed: (v) => Array.isArray(v) && v.length > 0 && v.every((h) => Number.isInteger(h) && h >= 1 && h <= 24),
  default_daily_demo_limit: (v) => Number.isInteger(v) && v >= 0 && v <= 1000,
  apk_download_url: (v) => typeof v === 'string',
  downloader_code: (v) => typeof v === 'string',
  web_tv_url: (v) => typeof v === 'string',
  whatsapp_template: (v) => typeof v === 'string' && v.length <= 2000,
  tmdb_api_key: (v) => typeof v === 'string' && v.length <= 500,
  low_balance_threshold: (v) => Number.isInteger(v) && v >= 0,
};

export async function updateSettings(patch) {
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (!VALIDATORS[k]) throw Object.assign(new Error(`Ajuste desconocido: ${k}`), { status: 400, code: 'unknown_setting' });
    if (!VALIDATORS[k](v)) throw Object.assign(new Error(`Valor inválido para ${k}`), { status: 400, code: 'invalid_setting' });
  }
  for (const [k, v] of Object.entries(patch)) {
    await q('insert into settings(key, value, updated_at) values ($1,$2,now()) on conflict (key) do update set value=excluded.value, updated_at=now()', [k, JSON.stringify(v)]);
  }
  return getSettings(true);
}
