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
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'cross-origin-opener-policy': 'same-origin',
  'x-robots-tag': 'noindex, nofollow',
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
  const noStore = ext === '.html' || rel.startsWith('panel/') || rel.startsWith('activar/');
  reply.headers(headers).header('content-type', TYPES[ext] ?? 'application/octet-stream');
  if (noStore) {
    reply
      .header('cache-control', 'no-store, no-cache, must-revalidate, max-age=0')
      .header('cdn-cache-control', 'no-store')
      .header('cloudflare-cdn-cache-control', 'no-store')
      .header('pragma', 'no-cache');
  } else {
    reply.header('cache-control', 'public, max-age=300');
  }
  return reply.send(data);
}

const TV_DISABLED_HTML = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AstralTV · App Android</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#000;color:#fff;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  .card{max-width:440px;width:100%;background:#110b1a;border:1px solid #2d1f47;border-radius:16px;padding:28px;text-align:center;box-shadow:0 12px 32px rgba(0,0,0,.5)}
  .badge{display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(138,43,255,.18);color:#c69cff;font-size:12px;font-weight:700;margin-bottom:12px}
  h1{margin:0 0 10px;font-size:24px}
  p{margin:0 0 20px;color:#b8a9d6;line-height:1.5;font-size:15px}
  .btn{display:block;padding:13px 18px;border-radius:10px;background:#8A2BFF;color:#fff;text-decoration:none;font-weight:700;margin-bottom:10px}
  .btn:hover{background:#5A00CC}
  .btn.alt{background:transparent;border:1px solid #2d1f47;color:#fff;font-weight:600}
</style>
</head>
<body>
  <div class="card">
    <img src="/panel/logo.png" alt="AstralTV" style="width:64px;height:64px;border-radius:14px;margin-bottom:10px">
    <div class="badge">AstralTV</div>
    <h1>Versión web pausada</h1>
    <p>Para ofrecerte la mejor estabilidad, el reproductor web está deshabilitado temporalmente. Descargá nuestra app oficial para Android, TV Box, Android TV y Fire TV.</p>
    <a class="btn" href="/apk/AstralTV.apk">📲 Descargar App Android (APK)</a>
    <a class="btn alt" href="/activar">📺 Activar una TV con código</a>
  </div>
</body>
</html>`;

function sendTvDisabled(reply) {
  return reply.code(200).headers(SECURITY).header('content-type', 'text/html; charset=utf-8').header('cache-control', 'no-cache').send(TV_DISABLED_HTML);
}

export default async function webRoutes(app) {
  app.get('/robots.txt', async (req, reply) => reply.header('content-type', 'text/plain; charset=utf-8').send('User-agent: *\nDisallow: /\n'));
  // Un Smart TV que entra a la raíz va a /tv/ solo si la Web App está habilitada; el resto, al panel
  app.get('/', async (req, reply) => reply.redirect(config.enableWebTv && TV_UA.test(req.headers['user-agent'] ?? '') ? '/tv/' : '/panel/'));
  app.get('/panel', async (req, reply) => reply.redirect('/panel/'));
  app.get('/panel/', async (req, reply) => sendFile(reply, 'panel/index.html'));
  app.get('/panel/*', async (req, reply) => sendFile(reply, path.join('panel', req.params['*'])));
  app.get('/activar', async (req, reply) => sendFile(reply, 'activar/index.html'));
  app.get('/activar/*', async (req, reply) => sendFile(reply, path.join('activar', req.params['*'])));

  // Web App cliente / modo Smart TV (deshabilitada por defecto para cuidar recursos del servidor)
  if (config.enableWebTv) {
    app.get('/tv', async (req, reply) => reply.redirect('/tv/'));
    app.get('/tv/', async (req, reply) => sendFile(reply, 'tv/index.html', TV_SECURITY));
    app.get('/tv/vendor/:file', async (req, reply) => {
      const rel = VENDOR[req.params.file];
      if (!rel) return reply.code(404).send({ error: 'not_found', message: 'No encontrado' });
      return sendFile(reply, rel, TV_SECURITY, MODULES);
    });
    app.get('/tv/*', async (req, reply) => sendFile(reply, path.join('tv', req.params['*']), TV_SECURITY));
  } else {
    app.get('/tv', async (req, reply) => sendTvDisabled(reply));
    app.get('/tv/', async (req, reply) => sendTvDisabled(reply));
    app.get('/tv/*', async (req, reply) => sendTvDisabled(reply));
  }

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
