import { q } from '../db.js';
import { config } from '../config.js';
import { device, verifyPassword, signDevice } from '../auth.js';
import { redis } from '../redis.js';
import { HttpError } from '../errors.js';
import { assertCanWatch } from '../services/accounts.js';
import { acquireScreen, releaseScreen, holdsScreen } from '../services/screens.js';
import { startPairing, pollPairing, activatePairing, guardAttempts, upsertDevice } from '../services/pairing.js';
import { clientCatalog, getPlayableItem, resolveStreamUrl, streamFormat } from '../services/catalog.js';
import { getSettings } from '../services/settings.js';
import { verifyCaptcha } from '../services/captcha.js';
import { assertNoHoneypot, clearLoginFailures, clientIp, dummyPasswordCheck, guardLogin, recordLoginFailure } from '../services/security.js';
import { randomToken } from '../util.js';

export default async function clientRoutes(app) {
  // ---------- Ingreso ----------
  app.post('/api/device/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const b = req.body ?? {};
    const ip = clientIp(req);
    const username = String(b.username ?? '').trim().toLowerCase();
    await guardLogin('customer', username, ip);
    const u = (await q(`select * from users where username=$1 and role='customer'`, [username])).rows[0];
    if (!u) {
      await dummyPasswordCheck(b.password);
      await recordLoginFailure('customer', username, ip);
      throw new HttpError(401, 'bad_credentials', 'Usuario o clave incorrectos');
    }
    const valid = await verifyPassword(b.password, u.password_hash);
    if (!valid) {
      await recordLoginFailure('customer', username, ip);
      throw new HttpError(401, 'bad_credentials', 'Usuario o clave incorrectos');
    }
    await clearLoginFailures('customer', username, ip);
    await assertCanWatch(u.id);
    const deviceId = await upsertDevice(u.id, b);
    return { token: signDevice(u.id, deviceId), deviceId };
  });

  // TV: pide código de 6 dígitos y lo muestra en grande
  app.post('/api/device/pair/start', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => startPairing(req.body ?? {}));
  // TV: consulta cada 3 s hasta que alguien active el código
  app.get('/api/device/pair/poll', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => pollPairing(req.query.code, req.query.secret));
  // Celular del cliente (página /activar): código + usuario y clave + CAPTCHA
  app.post('/api/pair/activate', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const b = req.body ?? {};
    const ip = clientIp(req);
    const username = String(b.username ?? '').trim().toLowerCase();
    assertNoHoneypot(b);
    await guardAttempts(ip);
    await guardLogin('customer', username, ip);
    await verifyCaptcha(b.captchaId, b.captchaAnswer);
    const u = (await q(`select * from users where username=$1 and role='customer'`, [username])).rows[0];
    if (!u) {
      await dummyPasswordCheck(b.password);
      await recordLoginFailure('customer', username, ip);
      throw new HttpError(401, 'bad_credentials', 'Usuario o clave incorrectos');
    }
    const valid = await verifyPassword(b.password, u.password_hash);
    if (!valid) {
      await recordLoginFailure('customer', username, ip);
      throw new HttpError(401, 'bad_credentials', 'Usuario o clave incorrectos');
    }
    await clearLoginFailures('customer', username, ip);
    await assertCanWatch(u.id);
    const r = await activatePairing(b.code, u.id, ip);
    return { activated: true, deviceName: r.deviceName };
  });

  // ---------- Cuenta y contenido (requiere token de dispositivo) ----------
  app.register(async (priv) => {
    priv.addHook('preHandler', device);

    priv.get('/api/me', async (req) => {
      const s = (await q(`select is_demo, demo_hours, max_screens, expires_at, status from subscriptions where customer_id=$1`, [req.customer.id])).rows[0];
      let access = { ok: true };
      try { await assertCanWatch(req.customer.id); } catch (e) { access = { ok: false, code: e.code, message: e.message }; }
      return { username: req.customer.username, deviceId: req.deviceId, subscription: { isDemo: s.is_demo, demoHours: s.demo_hours, maxScreens: s.max_screens, expiresAt: s.expires_at }, access };
    });

    priv.get('/api/catalog', async (req) => { await assertCanWatch(req.customer.id); return clientCatalog(req.query.type); });

    priv.get('/api/home', async (req) => {
      await assertCanWatch(req.customer.id);
      const [cont, featured, favs, liveRows, movieRows, seriesCats, ann, app] = await Promise.all([
        q(`select i.id, i.type, i.title, i.logo_url as logo, i.metadata, p.position_s, p.duration_s, p.updated_at
             from watch_progress p join catalog_items i on i.id=p.item_id join catalog_categories c on c.id=i.category_id
            where p.customer_id=$1 and not i.hidden and not c.hidden and i.type=c.type and i.type<>'live'
              and (p.duration_s is null or p.position_s < p.duration_s * 0.95)
            order by p.updated_at desc limit 20`, [req.customer.id]),
        q(`select i.id, i.type, i.title, i.logo_url as logo, i.metadata
             from catalog_items i join catalog_categories c on c.id=i.category_id
            where i.featured and not i.hidden and not c.hidden and i.type=c.type
            order by i.sort_order, i.updated_at desc limit 30`),
        q(`select i.id, i.type, i.title, i.logo_url as logo, i.metadata
             from favorites f join catalog_items i on i.id=f.item_id join catalog_categories c on c.id=i.category_id
            where f.customer_id=$1 and not i.hidden and not c.hidden and i.type=c.type
            order by f.created_at desc`, [req.customer.id]),
        q(`select i.id, i.type, i.title, i.logo_url as logo, i.metadata
             from catalog_items i join catalog_categories c on c.id=i.category_id
            where not i.hidden and not c.hidden and i.type='live' and c.type='live'
            order by i.featured desc, c.sort_order, i.sort_order, i.title limit 25`),
        q(`select i.id, i.type, i.title, i.logo_url as logo, i.metadata
             from catalog_items i join catalog_categories c on c.id=i.category_id
            where not i.hidden and not c.hidden and i.type='movie' and c.type='movie'
            order by i.featured desc, c.sort_order, i.sort_order, i.title limit 25`),
        clientCatalog('series'),
        q(`select id, message from announcements where active and starts_at <= now() and (ends_at is null or ends_at > now()) order by created_at desc`),
        q(`select version_code, version_name, apk_url, mandatory, notes from app_versions order by version_code desc limit 1`),
      ]);
      const seenSeries = new Set();
      const series = [];
      for (const cat of seriesCats) {
        for (const s of cat.series ?? []) {
          if (seenSeries.has(s.title)) continue;
          seenSeries.add(s.title);
          series.push(s);
          if (series.length >= 25) break;
        }
        if (series.length >= 25) break;
      }
      return {
        continueWatching: cont.rows,
        featured: featured.rows,
        favorites: favs.rows,
        liveChannels: liveRows.rows,
        movies: movieRows.rows,
        series,
        announcements: ann.rows,
        latestApp: app.rows[0] ?? null,
      };
    });

    priv.put('/api/favorites/:itemId', async (req) => { await q('insert into favorites (customer_id, item_id) values ($1,$2) on conflict do nothing', [req.customer.id, req.params.itemId]); return { favorite: true }; });
    priv.delete('/api/favorites/:itemId', async (req) => { await q('delete from favorites where customer_id=$1 and item_id=$2', [req.customer.id, req.params.itemId]); return { favorite: false }; });

    // ---------- Reproducción ----------
    // Valida vencimiento + tope de pantallas y entrega un enlace temporal único por equipo (revoca el ticket anterior)
    priv.post('/api/play', { config: { rateLimit: { max: 25, timeWindow: '1 minute' } } }, async (req) => {
      const sub = await assertCanWatch(req.customer.id);
      const item = await getPlayableItem(req.body?.itemId);
      const screens = await acquireScreen(req.customer.id, req.deviceId, sub.max_screens);
      const ttl = Math.max(1, Math.min(config.ticketMaxSeconds, Math.floor((new Date(sub.expires_at).getTime() - Date.now()) / 1000)));
      const ticket = randomToken(24);
      const prevTicket = await redis.get(`devticket:${req.deviceId}`);
      if (prevTicket) await redis.del(`ticket:${prevTicket}`);
      await redis.set(`ticket:${ticket}`, JSON.stringify({ itemId: item.id, customerId: req.customer.id, deviceId: req.deviceId }), 'EX', ttl);
      await redis.set(`devticket:${req.deviceId}`, ticket, 'EX', ttl);
      q('update devices set last_seen_at=now() where id=$1', [req.deviceId]).catch(() => {});
      return {
        streamUrl: `${config.publicBaseUrl}/s/${ticket}`, format: streamFormat(item), ticketExpiresIn: ttl, subscriptionExpiresAt: sub.expires_at,
        heartbeatEverySeconds: config.heartbeatSeconds, screens,
      };
    });

    // Latido cada 30 s mientras reproduce (+ guarda progreso de películas/series)
    priv.post('/api/heartbeat', async (req) => {
      let sub;
      try { sub = await assertCanWatch(req.customer.id); } catch (e) { await releaseScreen(req.customer.id, req.deviceId); return { ok: false, code: e.code, message: e.message }; }
      try { await acquireScreen(req.customer.id, req.deviceId, sub.max_screens); } catch (e) { return { ok: false, code: e.code, message: e.message }; }
      const b = req.body ?? {};
      if (b.itemId && Number.isFinite(b.positionS)) {
        await q(`insert into watch_progress (customer_id, item_id, position_s, duration_s) values ($1,$2,$3,$4)
                 on conflict (customer_id, item_id) do update set position_s=excluded.position_s, duration_s=coalesce(excluded.duration_s, watch_progress.duration_s), updated_at=now()`,
          [req.customer.id, b.itemId, Math.floor(b.positionS), Number.isFinite(b.durationS) ? Math.floor(b.durationS) : null]).catch(() => {});
      }
      return { ok: true, expiresAt: sub.expires_at };
    });

    priv.post('/api/stop', async (req) => { await releaseScreen(req.customer.id, req.deviceId); return { released: true }; });
  });

  // Enlace temporal: revalida todo en cada apertura y redirige al origen
  app.get('/s/:ticket', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (req, reply) => {
    const raw = await redis.get(`ticket:${req.params.ticket}`);
    if (!raw) throw new HttpError(410, 'ticket_expired', 'Enlace vencido');
    const t = JSON.parse(raw);
    await assertCanWatch(t.customerId);
    if (!(await holdsScreen(t.customerId, t.deviceId))) throw new HttpError(409, 'screen_released', 'La pantalla fue liberada. Volvé a dar Play');
    const item = await getPlayableItem(t.itemId);
    reply.header('Cache-Control', 'no-store');
    return reply.redirect(resolveStreamUrl(item), 302);
  });

  // Público: nombre de la marca para las apps (pantalla de código, títulos)
  app.get('/api/brand', async () => {
    const s = await getSettings();
    return { name: s.brand_name ?? 'AstralTV' };
  });

  app.get('/api/app/latest', async () => (await q('select version_code, version_name, apk_url, mandatory, notes from app_versions order by version_code desc limit 1')).rows[0] ?? null);
}
