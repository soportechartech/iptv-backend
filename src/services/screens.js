import { redis } from '../redis.js';
import { q } from '../db.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

const key = (customerId) => `screens:${customerId}`;
const ttlMs = () => config.screenTtlSeconds * 1000;

export async function acquireScreen(customerId, deviceId, maxScreens) {
  const [ok, inUse] = await redis.acquireScreen(key(customerId), Date.now(), ttlMs(), maxScreens, deviceId);
  if (!ok) {
    throw new HttpError(409, 'screen_limit',
      `Límite alcanzado (${inUse} de ${maxScreens} pantallas en uso). Detené la reproducción en otro dispositivo para mirar acá`,
      { inUse, maxScreens });
  }
  return { inUse, maxScreens };
}

export async function holdsScreen(customerId, deviceId) {
  const score = await redis.zscore(key(customerId), deviceId);
  return score !== null && Number(score) > Date.now() - ttlMs();
}

export const releaseScreen = (customerId, deviceId) => redis.zrem(key(customerId), deviceId);
export const releaseAllScreens = (customerId) => redis.del(key(customerId));

export async function activeScreens(customerId) {
  await redis.zremrangebyscore(key(customerId), '-inf', Date.now() - ttlMs());
  const arr = await redis.zrange(key(customerId), 0, -1, 'WITHSCORES');
  const out = [];
  for (let i = 0; i < arr.length; i += 2) out.push({ deviceId: arr[i], lastHeartbeat: new Date(Number(arr[i + 1])).toISOString() });
  return out;
}

// Pantallas en uso con el nombre del equipo (para el panel)
export async function activeScreensNamed(customerId) {
  const list = await activeScreens(customerId);
  if (!list.length) return list;
  const r = await q('select id, name, platform from devices where id = any($1::uuid[])', [list.map((s) => s.deviceId)]);
  const byId = Object.fromEntries(r.rows.map((d) => [d.id, d]));
  return list.map((s) => ({ ...s, name: byId[s.deviceId]?.name ?? null, platform: byId[s.deviceId]?.platform ?? null }));
}

// Equipos vinculados (TV, celular, APK) de un cliente
export async function listDevices(customerId) {
  const r = await q(
    `select id, name, platform, created_at, last_seen_at from devices
      where customer_id=$1 and revoked_at is null order by coalesce(last_seen_at, created_at) desc`, [customerId]);
  return r.rows.map((d) => ({ id: d.id, name: d.name, platform: d.platform, linkedAt: d.created_at, lastSeenAt: d.last_seen_at }));
}

// Desvincular un equipo: su sesión deja de valer y libera su pantalla al instante
export async function revokeDevice(customerId, deviceId) {
  const r = await q('update devices set revoked_at=now() where id=$1 and customer_id=$2 and revoked_at is null returning id', [deviceId, customerId]);
  await redis.zrem(key(customerId), deviceId);
  return { revoked: r.rowCount === 1 };
}
