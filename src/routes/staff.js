import { q } from '../db.js';
import { config } from '../config.js';
import { createStaffSession, revokeStaffSession, staff, verifyPassword } from '../auth.js';
import { HttpError } from '../errors.js';

export default async function staffRoutes(app) {
  app.post('/api/staff/login', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { username, password } = req.body ?? {};
    const u = (await q(`select * from users where username=$1 and role in ('owner','reseller')`, [String(username ?? '').toLowerCase()])).rows[0];
    if (!u || !(await verifyPassword(password, u.password_hash))) throw new HttpError(401, 'bad_credentials', 'Usuario o clave incorrectos');
    if (u.status === 'blocked' || u.status === 'disabled') throw new HttpError(403, 'account_blocked', 'Cuenta bloqueada. Contactá al administrador');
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
