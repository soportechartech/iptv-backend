import crypto from 'node:crypto';
import { redis } from '../redis.js';
import { q } from '../db.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { signDevice } from '../auth.js';
import { randomToken, safeEqual } from '../util.js';

const k = (code) => `pair:${code}`;
export const normalizeCode = (c) => String(c ?? '').replace(/\D/g, '');
export const displayCode = (c) => `${c.slice(0, 3)}-${c.slice(3)}`;

export async function upsertDevice(customerId, { fingerprint, name, platform }) {
  if (!fingerprint || String(fingerprint).length < 6) throw new HttpError(400, 'invalid_fingerprint', 'Falta el identificador del dispositivo');
  const r = await q(
    `insert into devices (customer_id, fingerprint, name, platform, last_seen_at) values ($1,$2,$3,$4,now())
     on conflict (customer_id, fingerprint) do update set name=excluded.name, platform=excluded.platform, revoked_at=null, last_seen_at=now()
     returning id`, [customerId, String(fingerprint).slice(0, 200), name ?? null, platform ?? null]);
  return r.rows[0].id;
}

// La TV pide un código y lo muestra en grande
export async function startPairing({ fingerprint, name, platform }) {
  if (!fingerprint || String(fingerprint).length < 6) throw new HttpError(400, 'invalid_fingerprint', 'Falta el identificador del dispositivo');
  const pollSecret = randomToken(24);
  for (let i = 0; i < 10; i++) {
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const ok = await redis.set(k(code), JSON.stringify({ status: 'pending', pollSecret, fingerprint, name, platform }), 'EX', config.pairCodeTtlSeconds, 'NX');
    if (ok) return { code, display: displayCode(code), pollSecret, expiresIn: config.pairCodeTtlSeconds };
  }
  throw new HttpError(503, 'pairing_busy', 'No se pudo generar un código, reintentá');
}

// Protección contra adivinar códigos: máx 20 intentos fallidos cada 10 min por IP
export async function guardAttempts(ip) {
  const n = Number((await redis.get(`pairfail:${ip}`)) ?? 0);
  if (n >= 20) throw new HttpError(429, 'too_many_attempts', 'Demasiados intentos. Esperá unos minutos');
}
async function failAttempt(ip) {
  const n = await redis.incr(`pairfail:${ip}`);
  if (n === 1) await redis.expire(`pairfail:${ip}`, 600);
}

// El cliente (celular /activar) o el revendedor ingresa el código -> la TV queda vinculada a esa cuenta
export async function activatePairing(rawCode, customerId, ip) {
  const code = normalizeCode(rawCode);
  const raw = code.length === 6 ? await redis.get(k(code)) : null;
  const data = raw ? JSON.parse(raw) : null;
  if (!data || data.status !== 'pending') {
    if (ip) await failAttempt(ip);
    throw new HttpError(404, 'invalid_code', 'Código inválido o vencido. Pedí uno nuevo en la TV');
  }
  const deviceId = await upsertDevice(customerId, data);
  const token = signDevice(customerId, deviceId);
  await redis.set(k(code), JSON.stringify({ ...data, status: 'activated', token, customerId, deviceId }), 'EX', 120);
  return { deviceId, deviceName: data.name ?? null };
}

// La TV consulta cada 2-3 s hasta recibir su token
export async function pollPairing(rawCode, secret) {
  const code = normalizeCode(rawCode);
  const raw = await redis.get(k(code));
  if (!raw) return { status: 'expired' };
  const data = JSON.parse(raw);
  if (!safeEqual(data.pollSecret, secret)) throw new HttpError(403, 'forbidden', 'Secreto inválido');
  if (data.status !== 'activated') return { status: 'pending' };
  await redis.del(k(code));
  return { status: 'activated', token: data.token, deviceId: data.deviceId };
}
