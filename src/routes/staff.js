import { q } from '../db.js';
import { config } from '../config.js';
import { createStaffSession, revokeStaffSession, staff, verifyPassword } from '../auth.js';
import { createCaptcha, verifyCaptcha } from '../services/captcha.js';
import { assertNoHoneypot, clearLoginFailures, clientIp, dummyPasswordCheck, guardLogin, recordLoginFailure } from '../services/security.js';
import { HttpError } from '../errors.js';

export default async function staffRoutes(app) {
  app.get('/api/captcha', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    return createCaptcha();
  });

  app.post('/api/staff/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const b = req.body ?? {};
    const ip = clientIp(req);
    const username = String(b.username ?? '').trim().toLowerCase();
    assertNoHoneypot(b);
    await guardLogin('staff', username, ip);
    await verifyCaptcha(b.captchaId, b.captchaAnswer);

    const u = (await q(`select * from users where username=$1 and role in ('owner','reseller')`, [username])).rows[0];
    if (!u) {
      await dummyPasswordCheck(b.password);
      await recordLoginFailure('staff', username, ip);
      throw new HttpError(401, 'bad_credentials', 'Usuario o clave incorrectos');
    }
    const valid = await verifyPassword(b.password, u.password_hash);
    if (!valid) {
      await recordLoginFailure('staff', username, ip);
      throw new HttpError(401, 'bad_credentials', 'Usuario o clave incorrectos');
    }
    if (u.status === 'blocked' || u.status === 'disabled') throw new HttpError(403, 'account_blocked', 'Cuenta bloqueada. Contactá al administrador');

    await clearLoginFailures('staff', username, ip);
    const sess = await createStaffSession(u);
    return {
      token: sess.token,
      role: u.role,
      idleTimeoutSeconds: sess.idleTimeoutSeconds,
      user: { id: u.id, username: u.username, displayName: u.display_name, status: u.status },
    };
  });

  app.post('/api/staff/ping', { preHandler: staff('owner', 'reseller') }, async () => ({
    ok: true,
    idleTimeoutSeconds: config.staffIdleSeconds,
  }));

  app.post('/api/staff/logout', { preHandler: staff('owner', 'reseller') }, async (req) => {
    await revokeStaffSession(req.staffJti);
    return { ok: true };
  });
}
