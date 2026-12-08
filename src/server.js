import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { config } from './config.js';
import { pool } from './db.js';
import { redis } from './redis.js';
import staffRoutes from './routes/staff.js';
import ownerRoutes from './routes/owner.js';
import resellerRoutes from './routes/reseller.js';
import clientRoutes from './routes/client.js';
import internalRoutes from './routes/internal.js';
import webRoutes from './routes/web.js';

export async function buildApp() {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, trustProxy: config.trustProxy, bodyLimit: 2 * 1024 * 1024 });

  await app.register(cors, { origin: config.corsOrigins.length ? config.corsOrigins : false });
  await app.register(rateLimit, { global: true, max: 300, timeWindow: '1 minute' });

  app.setErrorHandler((err, req, reply) => {
    const status = err.status ?? err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    const message = status >= 500 && !err.code ? 'Error interno' : err.message;
    reply.status(status).send({ error: err.code ?? 'error', message, ...(err.extra ?? {}) });
  });

  app.get('/api/health', async () => ({ ok: true }));
  await app.register(staffRoutes);
  await app.register(ownerRoutes);
  await app.register(resellerRoutes);
  await app.register(clientRoutes);
  await app.register(internalRoutes);
  await app.register(webRoutes);
  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const app = await buildApp();
  const shutdown = async () => { await app.close(); await pool.end(); redis.disconnect(); process.exit(0); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  await app.listen({ port: config.port, host: config.host });
}
