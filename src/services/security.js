// Controles de seguridad de acceso: IP real detrás de Cloudflare, bloqueo por usuario e IP en Redis,
// honeypot anti-bots y comparación en tiempo constante para evitar enumeración de usuarios.
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { redis } from '../redis.js';
import { HttpError } from '../errors.js';

const WINDOW_S = 15 * 60; // 15 minutos
const LOCK_S = 15 * 60;   // 15 minutos de bloqueo temporal
const MAX_FAIL_BY_SCOPE = { staff: 5, customer: 8 };
const MAX_FAIL_IP = 15;

// Hash bcrypt válido precalculado para igualar tiempos cuando el usuario no existe
const DUMMY_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8l4n6H8z5oV7B/9i7L5v7j9N7Y7Q6K';

export function clientIp(req) {
  if (config.trustProxy) {
    const cf = req.headers['cf-connecting-ip'];
    if (cf && typeof cf === 'string') return cf.trim();
  }
  return String(req.ip || 'unknown');
}

export function assertNoHoneypot(body) {
  if (body && typeof body.website === 'string' && body.website.trim().length > 0) {
    throw new HttpError(400, 'bot_detected', 'Solicitud bloqueada por verificación de seguridad');
  }
}

export async function dummyPasswordCheck(password) {
  await bcrypt.compare(String(password ?? ''), DUMMY_HASH).catch(() => {});
}

const normUser = (u) => String(u ?? '').trim().toLowerCase().slice(0, 64);

/** Verifica si el usuario o la IP están bloqueados temporalmente tras varios intentos fallidos. */
export async function guardLogin(scope, username, ip) {
  const u = normUser(username);
  const checks = [];
  if (u) checks.push(`lock:${scope}:user:${u}`);
  if (ip) checks.push(`lock:${scope}:ip:${ip}`);
  if (!checks.length) return;

  const ttls = await Promise.all(checks.map((k) => redis.ttl(k)));
  const maxTtl = Math.max(...ttls);
  if (maxTtl > 0) {
    const mins = Math.max(1, Math.ceil(maxTtl / 60));
    throw new HttpError(
      429,
      'account_locked',
      `Demasiados intentos fallidos. Por seguridad esperá ${mins} ${mins === 1 ? 'minuto' : 'minutos'} antes de volver a intentar.`,
    );
  }
}

/** Registra un intento de login fallido por usuario y por IP (frena ataques con proxies rotativos). */
export async function recordLoginFailure(scope, username, ip) {
  const u = normUser(username);
  const maxUser = MAX_FAIL_BY_SCOPE[scope] ?? 6;
  if (u) {
    const fk = `fail:${scope}:user:${u}`;
    const n = await redis.incr(fk);
    if (n === 1) await redis.expire(fk, WINDOW_S);
    if (n >= maxUser) {
      await redis.set(`lock:${scope}:user:${u}`, '1', 'EX', LOCK_S);
      await redis.del(fk);
    }
  }
  if (ip) {
    const ik = `fail:${scope}:ip:${ip}`;
    const n = await redis.incr(ik);
    if (n === 1) await redis.expire(ik, WINDOW_S);
    if (n >= MAX_FAIL_IP) {
      await redis.set(`lock:${scope}:ip:${ip}`, '1', 'EX', LOCK_S);
      await redis.del(ik);
    }
  }
}

/** Limpia los contadores de intentos fallidos al iniciar sesión correctamente. */
export async function clearLoginFailures(scope, username, ip) {
  const u = normUser(username);
  const keys = [];
  if (u) keys.push(`fail:${scope}:user:${u}`, `lock:${scope}:user:${u}`);
  if (ip) keys.push(`fail:${scope}:ip:${ip}`);
  if (keys.length) await redis.del(...keys);
}
