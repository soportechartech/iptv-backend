import crypto from 'node:crypto';
import { config } from './config.js';

const READABLE = 'abcdefghjkmnpqrstuvwxyz23456789';
export function randomPassword(len = 8) {
  let out = '';
  for (let i = 0; i < len; i++) out += READABLE[crypto.randomInt(READABLE.length)];
  return out;
}
export const randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');

export function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const fmt = new Intl.DateTimeFormat('es-AR', {
  timeZone: config.timezone, weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});
export function formatAR(d) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.day}/${p.month}/${p.year} a las ${p.hour}:${p.minute} hs`;
}

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
export const todayAR = () => dayFmt.format(new Date());

export function normUsername(u) {
  const v = String(u ?? '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(v)) throw Object.assign(new Error('Usuario inválido: 3 a 32 caracteres (letras, números, punto, guion)'), { status: 400, code: 'invalid_username' });
  return v;
}
export function checkPassword(p, min = 6) {
  if (typeof p !== 'string' || p.length < min || p.length > 64) throw Object.assign(new Error(`La clave debe tener entre ${min} y 64 caracteres`), { status: 400, code: 'invalid_password' });
  return p;
}
export const intIn = (v, min, max, name) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw Object.assign(new Error(`${name} debe ser un entero entre ${min} y ${max}`), { status: 400, code: 'invalid_' + name });
  return n;
};
