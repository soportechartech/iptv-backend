import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { q } from './db.js';
import { redis } from './redis.js';
import { HttpError } from './errors.js';
import { safeEqual, randomToken } from './util.js';

export const hashPassword = (p) => bcrypt.hash(p, 10);
export const verifyPassword = (p, h) => bcrypt.compare(String(p ?? ''), h);

const staffSessionKey = (jti) => `staff:sess:${jti}`;

export const signStaff = (user, jti = randomToken(16)) =>
  jwt.sign({ sub: user.id, role: user.role, typ: 'staff', jti }, config.jwtSecret, { expiresIn: '12h' });

export async function createStaffSession(user) {
  const jti = randomToken(16);
  const token = signStaff(user, jti);
  await redis.set(staffSessionKey(jti), String(user.id), 'EX', config.staffIdleSeconds);
  return { token, jti, idleTimeoutSeconds: config.staffIdleSeconds };
}

export async function revokeStaffSession(jti) {
  if (jti) await redis.del(staffSessionKey(jti));
}

export const signDevice = (customerId, deviceId) =>
  jwt.sign({ sub: customerId, did: deviceId, role: 'customer', typ: 'device' }, config.jwtSecret, { expiresIn: '180d' });

function bearer(req) {
  const h = req.headers.authorization ?? '';
  if (!h.startsWith('Bearer ')) throw new HttpError(401, 'unauthorized', 'Falta el token de acceso');
  try {
    return jwt.verify(h.slice(7), config.jwtSecret);
  } catch {
    throw new HttpError(401, 'invalid_token', 'Sesión vencida o inválida, ingresá de nuevo');
  }
}

// Owner y revendedores (con cierre automático por inactividad en Redis)
export function staff(...roles) {
  return async (req) => {
    const t = bearer(req);
    if (t.typ !== 'staff' || !roles.includes(t.role)) throw new HttpError(403, 'forbidden', 'Sin permiso para esta sección');
    if (!t.jti) throw new HttpError(401, 'session_expired', 'Sesión cerrada por inactividad. Ingresá de nuevo');
    const alive = await redis.get(staffSessionKey(t.jti));
    if (!alive) throw new HttpError(401, 'session_expired', 'Tu sesión se cerró por inactividad. Ingresá de nuevo');
    await redis.expire(staffSessionKey(t.jti), config.staffIdleSeconds);
    const r = await q('select * from users where id=$1', [t.sub]);
    const u = r.rows[0];
    if (!u || u.role !== t.role) throw new HttpError(401, 'invalid_token', 'Usuario inexistente');
    if (u.status === 'blocked' || u.status === 'disabled') throw new HttpError(403, 'account_blocked', 'Cuenta bloqueada. Contactá al administrador');
    req.user = u;
    req.staffJti = t.jti;
  };
}

// Revendedor pausado: puede ver, pero no crear ni renovar
export function assertActiveStaff(user) {
  if (user.status !== 'active') throw new HttpError(403, 'account_paused', 'Tu cuenta de revendedor está pausada: no podés crear ni renovar clientes');
}

// Dispositivo del cliente final (APK / Web App TV)
export async function device(req) {
  const t = bearer(req);
  if (t.typ !== 'device') throw new HttpError(403, 'forbidden', 'Token de dispositivo requerido');
  const r = await q(
    `select d.id as device_id, d.revoked_at, u.id, u.username, u.status
       from devices d join users u on u.id = d.customer_id where d.id=$1 and u.id=$2`, [t.did, t.sub]);
  const row = r.rows[0];
  if (!row || row.revoked_at) throw new HttpError(401, 'device_revoked', 'Este dispositivo fue desvinculado. Volvé a ingresar');
  req.customer = { id: row.id, username: row.username, status: row.status };
  req.deviceId = row.device_id;
}

// Llamadas de los workflows de Sim
export async function internal(req) {
  if (!safeEqual(req.headers['x-internal-key'], config.internalApiKey)) throw new HttpError(401, 'unauthorized', 'Clave interna inválida');
}
