import { q } from '../db.js';
import { staff, assertActiveStaff } from '../auth.js';
import { HttpError } from '../errors.js';
import { createCustomer, renewCustomer, listCustomers, updateCustomer, resetCustomerPassword, getCustomer, customerView, fichaFor, demosToday } from '../services/accounts.js';
import { releaseAllScreens, activeScreensNamed, listDevices, revokeDevice } from '../services/screens.js';
import { activatePairing } from '../services/pairing.js';
import { getSettings } from '../services/settings.js';
import { createPackCheckout } from '../services/mercadopago.js';
import { intIn } from '../util.js';

export default async function resellerRoutes(app) {
  app.addHook('preHandler', staff('reseller'));

  app.get('/api/reseller/me', async (req) => {
    const s = await getSettings();
    const u = req.user;
    const limit = u.daily_demo_limit ?? s.default_daily_demo_limit;
    const exp = (await q(`select count(*) from users c join subscriptions s on s.customer_id=c.id where c.parent_id=$1 and c.status='active' and s.status='active'
                           and not s.is_demo and s.expires_at > now() and s.expires_at <= now() + interval '72 hours'`, [u.id])).rows[0].count;
    return {
      id: u.id, username: u.username, displayName: u.display_name, status: u.status, creditBalance: u.credit_balance,
      demos: { today: await demosToday(u.id), dailyLimit: limit, hoursAllowed: s.demo_hours_allowed },
      creditCostByScreens: s.credit_cost_by_screens, daysPerCredit: s.days_per_credit, expiringIn72h: exp,
    };
  });

  // Alta de cliente: { kind:'demo', demoHours:1|2 } o { kind:'monthly', months, maxScreens }
  app.post('/api/reseller/customers', async (req) => { assertActiveStaff(req.user); return createCustomer(req.user, req.body ?? {}); });
  // filter: all | active | demos | expiring72h | expired
  app.get('/api/reseller/customers', async (req) => listCustomers({ parentId: req.user.id, filter: req.query.filter ?? 'all', search: req.query.search, limit: req.query.limit, offset: req.query.offset }));
  app.get('/api/reseller/customers/:id', async (req) => ({ ...customerView(await getCustomer(req.user, req.params.id)), screens: await activeScreensNamed(req.params.id), devices: await listDevices(req.params.id) }));
  app.post('/api/reseller/customers/:id/devices/:deviceId/revoke', async (req) => { await getCustomer(req.user, req.params.id); return revokeDevice(req.params.id, req.params.deviceId); });
  // "Activar mes completo (1 crédito)" sobre una demo, o renovar
  app.post('/api/reseller/customers/:id/renew', async (req) => { assertActiveStaff(req.user); return renewCustomer(req.user, req.params.id, req.body ?? {}); });
  app.patch('/api/reseller/customers/:id', async (req) => updateCustomer(req.user, req.params.id, req.body ?? {}));
  app.post('/api/reseller/customers/:id/reset-password', async (req) => resetCustomerPassword(req.user, req.params.id, req.body?.password));
  app.get('/api/reseller/customers/:id/whatsapp', async (req) => ({ whatsapp: await fichaFor(req.user, req.params.id) }));
  // "Liberar pantallas"
  app.post('/api/reseller/customers/:id/release-screens', async (req) => { await getCustomer(req.user, req.params.id); await releaseAllScreens(req.params.id); return { released: true }; });

  // "Pasame los 6 números que te aparecen en la tele"
  app.post('/api/reseller/pair', async (req) => {
    const { code, customerId } = req.body ?? {};
    await getCustomer(req.user, customerId);
    return activatePairing(code, customerId, `reseller:${req.user.id}`);
  });

  app.get('/api/reseller/ledger', async (req) => (await q(
    `select l.id, l.amount, l.balance_after, l.source, l.reference_note, l.created_at, c.username as customer
       from credit_ledger l left join users c on c.id=l.customer_id where l.reseller_id=$1 order by l.created_at desc limit $2`,
    [req.user.id, Math.min(Number(req.query.limit) || 100, 500)])).rows);

  // Recarga de saldo
  app.get('/api/reseller/packs', async () => (await q('select id, name, tier, credits, price_ars from credit_packs where active order by sort_order, credits')).rows);
  app.post('/api/reseller/packs/:id/checkout', async (req) => {
    const pack = (await q('select * from credit_packs where id=$1 and active', [req.params.id])).rows[0];
    if (!pack) throw new HttpError(404, 'pack_not_found', 'Pack no disponible');
    const s = await getSettings();
    return createPackCheckout({ pack, reseller: req.user, brand: s.brand_name });
  });
  app.post('/api/reseller/transfer-reports', async (req) => {
    const b = req.body ?? {};
    if (!['transfer', 'cash', 'usdt'].includes(b.method)) throw new HttpError(400, 'invalid_method', 'method: transfer, cash o usdt');
    const r = await q(`insert into transfer_reports (reseller_id, amount_ars, method, reference, credits_requested) values ($1,$2,$3,$4,$5) returning *`,
      [req.user.id, b.amountArs ?? null, b.method, b.reference ?? null, intIn(b.creditsRequested, 1, 100000, 'creditsRequested')]);
    return r.rows[0];
  });
  app.get('/api/reseller/transfer-reports', async (req) => (await q('select * from transfer_reports where reseller_id=$1 order by created_at desc limit 50', [req.user.id])).rows);
}
