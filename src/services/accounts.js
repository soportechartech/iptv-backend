import { q, tx } from '../db.js';
import { redis } from '../redis.js';
import { HttpError } from '../errors.js';
import { hashPassword } from '../auth.js';
import { adjustCredits } from './credits.js';
import { getSettings } from './settings.js';
import { buildFicha } from './ficha.js';
import { normUsername, checkPassword, randomPassword, intIn, todayAR } from '../util.js';

const DAY = 86400000;

export function creditCost(_settings, _maxScreens, months) {
  return months;
}

// Vista pública de un cliente (sin hash)
export function customerView(row) {
  const now = Date.now();
  const exp = new Date(row.expires_at).getTime();
  let state = 'active';
  if (row.status !== 'active' || row.sub_status === 'disabled') state = 'disabled';
  else if (exp <= now) state = 'expired';
  return {
    id: row.id, username: row.username, displayName: row.display_name, phone: row.phone, notes: row.notes,
    parentId: row.parent_id, createdAt: row.created_at,
    subscription: {
      id: row.subscription_id, isDemo: row.is_demo, demoHours: row.demo_hours, maxScreens: row.max_screens,
      startsAt: row.starts_at, expiresAt: row.expires_at, state,
      remainingHours: state === 'active' ? Math.round(((exp - now) / 3600000) * 10) / 10 : 0,
    },
  };
}

const CUSTOMER_SELECT = `
  select u.id, u.username, u.display_name, u.phone, u.notes, u.parent_id, u.status, u.created_at,
         s.id as subscription_id, s.is_demo, s.demo_hours, s.max_screens, s.starts_at, s.expires_at, s.status as sub_status
    from users u join subscriptions s on s.customer_id = u.id`;

export async function getCustomer(actor, customerId, client = null) {
  const db = client ?? { query: q };
  const r = await db.query(`${CUSTOMER_SELECT} where u.id=$1 and u.role='customer'`, [customerId]);
  const row = r.rows[0];
  if (!row) throw new HttpError(404, 'customer_not_found', 'Cliente no encontrado');
  if (actor.role === 'reseller' && row.parent_id !== actor.id) throw new HttpError(404, 'customer_not_found', 'Cliente no encontrado');
  return row;
}

export async function listCustomers({ parentId = null, filter = 'all', search = null, limit = 200, offset = 0 }) {
  const where = [`u.role='customer'`];
  const params = [];
  if (parentId) { params.push(parentId); where.push(`u.parent_id=$${params.length}`); }
  if (search) {
    const raw = String(search).trim().toLowerCase();
    const digits = raw.replace(/\D/g, '');
    params.push(`%${raw}%`);
    const pTxt = `$${params.length}`;
    if (digits.length >= 3) {
      params.push(`%${digits}%`);
      const pDig = `$${params.length}`;
      where.push(`(u.username like ${pTxt} or lower(coalesce(u.display_name,'')) like ${pTxt} or lower(coalesce(u.phone,'')) like ${pTxt} or regexp_replace(coalesce(u.phone,''), '\\D', '', 'g') like ${pDig})`);
    } else {
      where.push(`(u.username like ${pTxt} or lower(coalesce(u.display_name,'')) like ${pTxt} or lower(coalesce(u.phone,'')) like ${pTxt})`);
    }
  }
  const active = `u.status='active' and s.status='active' and s.expires_at > now()`;
  if (filter === 'active') where.push(active);
  else if (filter === 'demos') where.push(`${active} and s.is_demo`);
  else if (filter === 'expiring72h') where.push(`${active} and not s.is_demo and s.expires_at <= now() + interval '72 hours'`);
  else if (filter === 'expired') where.push(`s.expires_at <= now()`);
  else if (filter !== 'all') throw new HttpError(400, 'invalid_filter', 'Filtro inválido (all, active, demos, expiring72h, expired)');
  params.push(Math.min(Number(limit) || 200, 500), Number(offset) || 0);
  const order = filter === 'expiring72h' ? 's.expires_at asc' : 'u.created_at desc';
  const r = await q(`${CUSTOMER_SELECT} where ${where.join(' and ')} order by ${order} limit $${params.length - 1} offset $${params.length}`, params);
  return r.rows.map(customerView);
}

async function reserveDemo(actor, settings) {
  if (actor.role !== 'reseller') return null;
  const limit = actor.daily_demo_limit ?? settings.default_daily_demo_limit ?? 15;
  const key = `demos:${actor.id}:${todayAR()}`;
  const n = await redis.incr(key);
  if (n === 1) await redis.expire(key, 2 * 86400);
  if (n > limit) {
    await redis.decr(key);
    throw new HttpError(429, 'demo_limit_reached', `Llegaste al máximo de ${limit} demos por día. Se renueva a las 00:00`);
  }
  return key;
}

export async function demosToday(resellerId) {
  return Number((await redis.get(`demos:${resellerId}:${todayAR()}`)) ?? 0);
}

/**
 * Crea cliente + suscripción.
 *  kind 'demo'    -> demoHours (1 o 2 por defecto), no descuenta créditos (cupo diario por revendedor)
 *  kind 'monthly' -> months (1..12): descuenta créditos si lo crea un revendedor; el Owner no paga
 *  Owner puede usar 'days' para clientes directos de duración libre.
 */
export async function createCustomer(actor, body) {
  const settings = await getSettings();
  const username = normUsername(body.username);
  const password = body.password ? checkPassword(body.password) : randomPassword();
  const maxScreens = intIn(body.maxScreens ?? 1, 1, 3, 'maxScreens');
  const kind = body.kind;
  if (!['demo', 'monthly'].includes(kind)) throw new HttpError(400, 'invalid_kind', "kind debe ser 'demo' o 'monthly'");

  let demoHours = null, months = null, durationMs;
  if (kind === 'demo') {
    demoHours = intIn(body.demoHours ?? 1, 1, 24, 'demoHours');
    if (!settings.demo_hours_allowed.includes(demoHours)) throw new HttpError(400, 'invalid_demo_hours', `Demos permitidas: ${settings.demo_hours_allowed.join(' o ')} hora(s)`);
    durationMs = demoHours * 3600000;
  } else if (actor.role === 'owner' && body.days) {
    durationMs = intIn(body.days, 1, 3660, 'days') * DAY;
  } else {
    months = intIn(body.months ?? 1, 1, 12, 'months');
    durationMs = months * settings.days_per_credit * DAY;
  }

  const demoKey = kind === 'demo' ? await reserveDemo(actor, settings) : null;
  const passwordHash = await hashPassword(password);
  try {
    const result = await tx(async (c) => {
      const exists = await c.query('select 1 from users where username=$1', [username]);
      if (exists.rowCount) throw new HttpError(409, 'username_taken', `El usuario "${username}" ya existe`);
      const u = await c.query(
        `insert into users (username, password_hash, role, parent_id, display_name, phone, notes)
         values ($1,$2,'customer',$3,$4,$5,$6) returning id`,
        [username, passwordHash, actor.id, body.displayName ?? null, body.phone ?? null, body.notes ?? null]);
      const customerId = u.rows[0].id;
      const expiresAt = new Date(Date.now() + durationMs);
      const s = await c.query(
        `insert into subscriptions (customer_id, created_by_id, is_demo, demo_hours, max_screens, expires_at)
         values ($1,$2,$3,$4,$5,$6) returning id`,
        [customerId, actor.id, kind === 'demo', demoHours, maxScreens, expiresAt]);
      let balance = actor.credit_balance;
      if (kind === 'monthly' && actor.role === 'reseller') {
        const cost = creditCost(settings, maxScreens, months);
        const adj = await adjustCredits(c, {
          resellerId: actor.id, amount: -cost, source: 'spend_new', customerId, subscriptionId: s.rows[0].id, actorId: actor.id,
          note: `Alta ${username}: ${months} mes(es), ${maxScreens} pantalla(s)`,
        });
        balance = adj.balance;
      }
      return { customerId, balance };
    });
    const row = await getCustomer({ role: 'owner' }, result.customerId);
    const view = customerView(row);
    return {
      customer: view, password, creditBalance: actor.role === 'reseller' ? result.balance : undefined,
      whatsapp: buildFicha(settings, { username, password, maxScreens, expiresAt: row.expires_at, isDemo: row.is_demo, demoHours }),
    };
  } catch (err) {
    if (demoKey) await redis.decr(demoKey);
    throw err;
  }
}

/**
 * Renovar o convertir demo -> mes completo (mismo usuario, la TV queda vinculada).
 * Regla: si la suscripción mensual tiene tiempo vigente (expires_at > now), los días se SUMAN al vencimiento actual;
 * si venció o es demo, arrancan hoy.
 */
export async function renewCustomer(actor, customerId, body = {}) {
  const settings = await getSettings();
  const months = intIn(body.months ?? 1, 1, 12, 'months');
  return tx(async (c) => {
    const row = await getCustomer(actor, customerId, c);
    const sub = (await c.query('select * from subscriptions where id=$1 for update', [row.subscription_id])).rows[0];
    const maxScreens = intIn(body.maxScreens ?? sub.max_screens, 1, 3, 'maxScreens');
    const now = Date.now();
    const currentExp = new Date(sub.expires_at).getTime();
    const base = !sub.is_demo && Number.isFinite(currentExp) && currentExp > now ? currentExp : now;
    const newExpiry = new Date(base + months * settings.days_per_credit * DAY);
    const source = sub.is_demo ? 'spend_convert' : 'spend_renew';
    let balance;
    if (actor.role === 'reseller') {
      const adj = await adjustCredits(c, {
        resellerId: actor.id, amount: -creditCost(settings, maxScreens, months), source, customerId, subscriptionId: sub.id, actorId: actor.id,
        note: `${sub.is_demo ? 'Demo convertida a mes completo' : 'Renovación'} ${row.username}: ${months} mes(es), ${maxScreens} pantalla(s)`,
      });
      balance = adj.balance;
    }
    await c.query(
      `update subscriptions set is_demo=false, demo_hours=null, max_screens=$1, expires_at=$2,
              starts_at = case when is_demo or expires_at <= now() then now() else starts_at end,
              status='active', updated_at=now() where id=$3`, [maxScreens, newExpiry, sub.id]);
    const fresh = await getCustomer(actor, customerId, c);
    return {
      customer: customerView(fresh), creditBalance: balance, converted: sub.is_demo,
      whatsapp: buildFicha(settings, { username: fresh.username, password: null, maxScreens, expiresAt: fresh.expires_at, isDemo: false }),
    };
  });
}

export async function updateCustomer(actor, customerId, body = {}) {
  const userSets = [], userParams = [];
  if (body.status !== undefined) {
    if (!['active', 'disabled'].includes(body.status)) throw new HttpError(400, 'invalid_status', "status: 'active' o 'disabled'");
    userParams.push(body.status); userSets.push(`status=$${userParams.length}`);
  }
  for (const [k, col] of [['displayName', 'display_name'], ['phone', 'phone'], ['notes', 'notes']]) {
    if (body[k] !== undefined) { userParams.push(body[k]); userSets.push(`${col}=$${userParams.length}`); }
  }

  const subSets = [], subParams = [];
  if (body.maxScreens !== undefined) {
    const ms = intIn(body.maxScreens, 1, 3, 'maxScreens');
    subParams.push(ms); subSets.push(`max_screens=$${subParams.length}`);
  }
  if (body.expiresAt !== undefined) {
    if (actor.role !== 'owner') throw new HttpError(403, 'forbidden', 'Solo el administrador puede editar la fecha de vencimiento');
    const exp = new Date(body.expiresAt);
    if (Number.isNaN(exp.getTime())) throw new HttpError(400, 'invalid_expires_at', 'Fecha de vencimiento inválida');
    subParams.push(exp); subSets.push(`expires_at=$${subParams.length}`);
    if (exp.getTime() > Date.now()) { subSets.push('is_demo=false', 'demo_hours=null'); }
  }

  await tx(async (c) => {
    const row = await getCustomer(actor, customerId, c);
    if (userSets.length) {
      userParams.push(customerId);
      await c.query(`update users set ${userSets.join(', ')}, updated_at=now() where id=$${userParams.length}`, userParams);
    }
    if (subSets.length) {
      subParams.push(row.subscription_id);
      await c.query(`update subscriptions set ${subSets.join(', ')}, updated_at=now() where id=$${subParams.length}`, subParams);
    }
  });
  if (body.status === 'disabled') await redis.del(`screens:${customerId}`);
  return customerView(await getCustomer(actor, customerId));
}

export async function resetCustomerPassword(actor, customerId, newPassword) {
  const settings = await getSettings();
  const row = await getCustomer(actor, customerId);
  const password = newPassword ? checkPassword(newPassword) : randomPassword();
  await q('update users set password_hash=$1, updated_at=now() where id=$2', [await hashPassword(password), customerId]);
  return {
    password,
    whatsapp: buildFicha(settings, { username: row.username, password, maxScreens: row.max_screens, expiresAt: row.expires_at, isDemo: row.is_demo, demoHours: row.demo_hours }),
  };
}

export async function fichaFor(actor, customerId) {
  const settings = await getSettings();
  const row = await getCustomer(actor, customerId);
  return buildFicha(settings, { username: row.username, password: null, maxScreens: row.max_screens, expiresAt: row.expires_at, isDemo: row.is_demo, demoHours: row.demo_hours });
}

/** ¿Puede este cliente mirar ahora? Devuelve la suscripción o lanza un error con mensaje para la pantalla. */
export async function assertCanWatch(customerId) {
  const r = await q(
    `select u.status as customer_status, s.*, p.role as parent_role, p.status as parent_status, p.suspend_policy
       from users u join subscriptions s on s.customer_id=u.id left join users p on p.id=u.parent_id
      where u.id=$1`, [customerId]);
  const s = r.rows[0];
  if (!s || s.customer_status !== 'active' || s.status !== 'active') throw new HttpError(403, 'account_disabled', 'Tu cuenta está desactivada. Contactá a tu vendedor');
  if (new Date(s.expires_at).getTime() <= Date.now()) {
    throw new HttpError(403, 'expired', s.is_demo ? 'Tu demo terminó. Pedile a tu vendedor que active el mes completo' : 'Tu suscripción venció. Contactá a tu vendedor para renovar');
  }
  if (s.parent_role === 'reseller' && s.parent_status !== 'active' && s.suspend_policy === 'pause_network') {
    throw new HttpError(403, 'reseller_suspended', 'Servicio pausado temporalmente. Contactá a tu vendedor');
  }
  return s;
}
