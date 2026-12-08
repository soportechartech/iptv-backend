// Sirve el panel web (Owner + Revendedor), la página /activar y la Web App TV (/tv) desde la misma netbook.
// Mismo origen que la API: no hace falta CORS ni otro servidor.
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web');
const MODULES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../node_modules');
// Reproductores servidos desde node_modules (sin CDN externo: la CSP solo permite scripts propios)
const VENDOR = {
  'hls.min.js': 'hls.js/dist/hls.min.js',
  'mpegts.js': 'mpegts.js/dist/mpegts.js',
};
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
// La Web App TV reproduce video del origen (redirigido desde /s/<ticket>): necesita media/connect hacia afuera y workers blob: de hls.js
const TV_SECURITY = {
  ...SECURITY,
  'content-security-policy': "default-src 'self'; img-src 'self' data: blob: https: http:; media-src 'self' blob: data: https: http:; connect-src 'self' https: http:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const TV_UA = /SMART-TV|SmartTV|Tizen|Web0S|webOS|NetCast|HbbTV|BRAVIA|AFT[A-Z]|GoogleTV|Android TV|CrKey/i;

async function sendFile(reply, rel, headers = SECURITY, root = ROOT) {
  const full = path.resolve(root, rel);
  if (!full.startsWith(root + path.sep)) return reply.code(404).send({ error: 'not_found', message: 'No encontrado' });
  let data;
  try { data = await fs.readFile(full); } catch { return reply.code(404).send({ error: 'not_found', message: 'No encontrado' }); }
  const ext = path.extname(full);
  reply.headers(headers).header('content-type', TYPES[ext] ?? 'application/octet-stream')
    .header('cache-control', ext === '.html' || rel.startsWith('panel/') ? 'no-cache' : 'public, max-age=300');
  return reply.send(data);
}

export default async function webRoutes(app) {
  // Un Smart TV que entra a la raíz va directo a la Web App TV; el resto, al panel
  app.get('/', async (req, reply) => reply.redirect(TV_UA.test(req.headers['user-agent'] ?? '') ? '/tv/' : '/panel/'));
  app.get('/panel', async (req, reply) => reply.redirect('/panel/'));
  app.get('/panel/', async (req, reply) => sendFile(reply, 'panel/index.html'));
  app.get('/panel/*', async (req, reply) => sendFile(reply, path.join('panel', req.params['*'])));
  app.get('/activar', async (req, reply) => sendFile(reply, 'activar/index.html'));
  app.get('/activar/*', async (req, reply) => sendFile(reply, path.join('activar', req.params['*'])));

  // Web App cliente / modo Smart TV (Samsung Tizen, LG webOS, navegador)
  app.get('/tv', async (req, reply) => reply.redirect('/tv/'));
  app.get('/tv/', async (req, reply) => sendFile(reply, 'tv/index.html', TV_SECURITY));
  app.get('/tv/vendor/:file', async (req, reply) => {
    const rel = VENDOR[req.params.file];
    if (!rel) return reply.code(404).send({ error: 'not_found', message: 'No encontrado' });
    return sendFile(reply, rel, TV_SECURITY, MODULES);
  });
  app.get('/tv/*', async (req, reply) => sendFile(reply, path.join('tv', req.params['*']), TV_SECURITY));

  // Descarga del APK de AstralTV (celulares, TV Box, Fire TV con Downloader). Los archivos viven en APK_DIR.
  app.get('/apk', async (req, reply) => reply.redirect('/apk/AstralTV.apk'));
  app.get('/apk/:file', async (req, reply) => {
    const name = String(req.params.file);
    if (!/^[\w.-]+\.apk$/i.test(name)) return reply.code(404).send({ error: 'not_found', message: 'No encontrado' });
    const full = path.join(path.resolve(config.apkDir), name);
    let st;
    try { st = await fs.stat(full); } catch { st = null; }
    if (!st?.isFile()) return reply.code(404).send({ error: 'not_found', message: 'Todavía no hay una versión publicada' });
    reply.headers(SECURITY)
      .header('content-type', 'application/vnd.android.package-archive')
      .header('content-length', st.size)
      .header('content-disposition', `attachment; filename="${name}"`)
      .header('cache-control', 'no-cache');
    return reply.send(createReadStream(full));
  });
}
