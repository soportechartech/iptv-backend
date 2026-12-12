import Redis from 'ioredis';
import { config } from './config.js';

export const redis = new Redis(config.redisUrl, { maxRetriesPerRequest: 2, enableAutoPipelining: true });
redis.on('error', (err) => console.error('[redis] Error de conexión:', err.message));

// Reserva/renueva una pantalla de forma ATÓMICA (evita que 2 equipos entren a la vez en el último cupo).
// KEYS[1]=screens:<customerId>  ARGV: nowMs, ttlMs, maxScreens, deviceId  -> {ok(1|0), enUso}
redis.defineCommand('acquireScreen', {
  numberOfKeys: 1,
  lua: `
local key = KEYS[1]
local now = tonumber(ARGV[1]); local ttl = tonumber(ARGV[2]); local max = tonumber(ARGV[3]); local dev = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - ttl)
if redis.call('ZSCORE', key, dev) then
  redis.call('ZADD', key, now, dev); redis.call('PEXPIRE', key, ttl * 2)
  return {1, redis.call('ZCARD', key)}
end
local n = redis.call('ZCARD', key)
if n >= max then return {0, n} end
redis.call('ZADD', key, now, dev); redis.call('PEXPIRE', key, ttl * 2)
return {1, n + 1}`,
});
