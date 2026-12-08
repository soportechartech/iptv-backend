// Sirve el panel web (Owner + Revendedor) y la página /activar desde la misma netbook.
// Mismo origen que la API: no hace falta CORS ni otro servidor.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; img-src 'self' data: https: http:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

async function sendFile(reply, rel) {
  const full = path.resolve(ROOT, rel);
  if (!full.startsWith(ROOT + path.sep)) return reply.code(404).send({ error: 'not_found', message: 'No encontrado' });
  let data;
  try { data = await fs.readFile(full); } catch { return reply.code(404).send({ error: 'not_found', message: 'No encontrado' }); }
  const ext = path.extname(full);
  reply.headers(SECURITY).header('content-type', TYPES[ext] ?? 'application/octet-stream')
    .header('cache-control', ext === '.html' ? 'no-cache' : 'public, max-age=300');
  return reply.send(data);
}

export default async function webRoutes(app) {
  app.get('/', async (req, reply) => reply.redirect('/panel/'));
  app.get('/panel', async (req, reply) => reply.redirect('/panel/'));
  app.get('/panel/', async (req, reply) => sendFile(reply, 'panel/index.html'));
  app.get('/panel/*', async (req, reply) => sendFile(reply, path.join('panel', req.params['*'])));
  app.get('/activar', async (req, reply) => sendFile(reply, 'activar/index.html'));
  app.get('/activar/*', async (req, reply) => sendFile(reply, path.join('activar', req.params['*'])));
}
