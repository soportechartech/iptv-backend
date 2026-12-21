import { q, tx } from '../db.js';
import { staff, hashPassword } from '../auth.js';
import { HttpError } from '../errors.js';
import { adjustCredits } from '../services/credits.js';
import { createCustomer, renewCustomer, listCustomers, updateCustomer, resetCustomerPassword, getCustomer, customerView, fichaFor } from '../services/accounts.js';
import { activatePairing } from '../services/pairing.js';
import { buildSummary } from '../services/summary.js';
import { releaseAllScreens, activeScreensNamed, listDevices, revokeDevice } from '../services/screens.js';
import { getSettings, updateSettings } from '../services/settings.js';
import {
  importM3U, createCatalogItem, updateCatalogItem, deleteCatalogItem,
  createCatalogCategory, updateCatalogCategory, mergeCatalogCategories, deleteCatalogCategory,
  moveCatalogItems, bulkUpdateCatalogItems, bulkDeleteCatalogItems, clearCatalogItems,
  listCatalogItems, checkCatalogDuplicate, checkCatalogOnline, scanCatalogOffline,
} from '../services/catalog.js';
import { getActiveImportJob, getImportJob, cancelImportJob, dismissImportJob } from '../services/importJobs.js';
import { inspectXtream, importXtream } from '../services/xtream.js';
import { enrichCatalogItem, enrichCatalogBatch } from '../services/tmdb.js';
import { normUsername, checkPassword, intIn } from '../util.js';

const MANUAL_SOURCES = ['manual_transfer', 'manual_cash', 'manual_usdt', 'manual_adjust', 'bonus'];

function parseDateBound(raw, { endOfDay = false } = {}) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  // Fecha calendario YYYY-MM-DD en horario Argentina (-03:00): "Hasta" incluye el día completo
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const start = new Date(`${s}T00:00:00-03:00`);
    if (Number.isNaN(start.getTime())) throw new HttpError(400, 'invalid_date', 'Fecha inválida');
    return endOfDay ? new Date(start.getTime() + 86400000).toISOString() : start.toISOString();
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, 'invalid_date', 'Fecha inválida');
  return d.toISOString();
}

export default async function ownerRoutes(app) {
  app.addHook('preHandler', staff('owner'));

  // ---------- Inicio del panel ----------
  app.get('/api/owner/dashboard', async () => buildSummary());
  app.get('/api/owner/me', async (req) => ({ id: req.user.id, username: req.user.username, displayName: req.user.display_name, role: 'owner' }));

  // ---------- Revendedores ----------
  app.get('/api/owner/resellers', async () => {
    const r = await q(`
      select u.id, u.username, u.display_name, u.phone, u.status, u.suspend_policy, u.credit_balance, u.daily_demo_limit, u.created_at,
             count(c.id) filter (where s.expires_at > now() and s.status='active' and c.status='active') as active_customers,
             count(c.id) as total_customers
        from users u left join users c on c.parent_id=u.id and c.role='customer' left join subscriptions s on s.customer_id=c.id
       where u.role='reseller' group by u.id order by u.created_at desc`);
    return r.rows;
  });

  app.post('/api/owner/resellers', async (req) => {
    const b = req.body ?? {};
    const username = normUsername(b.username);
    const hash = await hashPassword(checkPassword(b.password, 8));
    return tx(async (c) => {
      if ((await c.query('select 1 from users where username=$1', [username])).rowCount) throw new HttpError(409, 'username_taken', `El usuario "${username}" ya existe`);
      const u = (await c.query(
        `insert into users (username, password_hash, role, parent_id, display_name, phone, daily_demo_limit, suspend_policy)
         values ($1,$2,'reseller',$3,$4,$5,$6,coalesce($7,'keep_clients')) returning id, username`,
        [username, hash, req.user.id, b.displayName ?? null, b.phone ?? null, b.dailyDemoLimit ?? null, b.suspendPolicy ?? null])).rows[0];
      let balance = 0;
      if (b.initialCredits) {
        balance = (await adjustCredits(c, { resellerId: u.id, amount: intIn(b.initialCredits, 1, 100000, 'initialCredits'), source: b.initialSource ?? 'manual_adjust', note: b.initialNote ?? 'Saldo inicial', actorId: req.user.id })).balance;
      }
      return { id: u.id, username: u.username, creditBalance: balance };
    });
  });

  // Pausar / bloquear / reactivar + qué pasa con su red de clientes
  app.patch('/api/owner/resellers/:id', async (req) => {
    const b = req.body ?? {};
    const sets = [], params = [];
    const add = (col, v) => { params.push(v); sets.push(`${col}=$${params.length}`); };
    if (b.status !== undefined) { if (!['active', 'paused', 'blocked'].includes(b.status)) throw new HttpError(400, 'invalid_status', 'status: active, paused o blocked'); add('status', b.status); }
    if (b.suspendPolicy !== undefined) { if (!['keep_clients', 'pause_network'].includes(b.suspendPolicy)) throw new HttpError(400, 'invalid_policy', 'suspendPolicy: keep_clients o pause_network'); add('suspend_policy', b.suspendPolicy); }
    if (b.dailyDemoLimit !== undefined) add('daily_demo_limit', b.dailyDemoLimit === null ? null : intIn(b.dailyDemoLimit, 0, 1000, 'dailyDemoLimit'));
    if (b.displayName !== undefined) add('display_name', b.displayName);
    if (b.phone !== undefined) add('phone', b.phone);
    if (b.password !== undefined) add('password_hash', await hashPassword(checkPassword(b.password, 8)));
    if (!sets.length) throw new HttpError(400, 'nothing_to_update', 'Nada para actualizar');
    params.push(req.params.id);
    let r;
    try {
      r = await q(`update users set ${sets.join(', ')}, updated_at=now() where id=$${params.length} and role='reseller'
                   returning id, username, status, suspend_policy, daily_demo_limit, credit_balance`, params);
    } catch (err) {
      if (err.code === '22P02') throw new HttpError(404, 'reseller_not_found', 'Revendedor no encontrado');
      throw err;
    }
    if (!r.rowCount) throw new HttpError(404, 'reseller_not_found', 'Revendedor no encontrado');
    return r.rows[0];
  });

  // ---------- Créditos y ledger ----------
  app.post('/api/owner/credits', async (req) => {
    const b = req.body ?? {};
    if (!MANUAL_SOURCES.includes(b.source)) throw new HttpError(400, 'invalid_source', `source: ${MANUAL_SOURCES.join(', ')}`);
    if (!b.note || String(b.note).trim().length < 3) throw new HttpError(400, 'note_required', 'Dejá el comprobante o una nota (ej. "Transferencia BBVA #1234")');
    const amount = intIn(b.amount, -100000, 100000, 'amount');
    return tx((c) => adjustCredits(c, { resellerId: b.resellerId, amount, source: b.source, note: b.note, externalRef: b.externalRef ?? null, actorId: req.user.id }));
  });

  app.get('/api/owner/ledger', async (req) => {
    const { resellerId, from, to, limit = 200, offset = 0 } = req.query;
    const where = [], params = [];
    if (resellerId) { params.push(resellerId); where.push(`l.reseller_id=$${params.length}`); }
    const fromIso = parseDateBound(from, { endOfDay: false });
    const toIso = parseDateBound(to, { endOfDay: true });
    if (fromIso) { params.push(fromIso); where.push(`l.created_at >= $${params.length}`); }
    if (toIso) { params.push(toIso); where.push(`l.created_at < $${params.length}`); }
    params.push(Math.min(Math.max(Number(limit) || 200, 1), 1000), Math.max(Number(offset) || 0, 0));
    try {
      const r = await q(`
        select l.*, r.username as reseller, c.username as customer, a.username as actor
          from credit_ledger l join users r on r.id=l.reseller_id left join users c on c.id=l.customer_id left join users a on a.id=l.actor_id
         ${where.length ? 'where ' + where.join(' and ') : ''} order by l.created_at desc limit $${params.length - 1} offset $${params.length}`, params);
      return r.rows;
    } catch (err) {
      if (err.code === '22P02') return [];
      throw err;
    }
  });

  // ---------- Transferencias informadas por revendedores ----------
  app.get('/api/owner/transfer-reports', async (req) => {
    const status = req.query.status ?? 'pending';
    return (await q(`select t.*, u.username as reseller from transfer_reports t join users u on u.id=t.reseller_id where t.status=$1 order by t.created_at`, [status])).rows;
  });
  app.post('/api/owner/transfer-reports/:id/approve', async (req) => tx(async (c) => {
    let t;
    try { t = (await c.query(`select * from transfer_reports where id=$1 for update`, [req.params.id])).rows[0]; }
    catch (err) { if (err.code === '22P02') throw new HttpError(404, 'report_not_pending', 'Aviso inexistente o ya resuelto'); throw err; }
    if (!t || t.status !== 'pending') throw new HttpError(404, 'report_not_pending', 'Aviso inexistente o ya resuelto');
    const credits = intIn(req.body?.credits ?? t.credits_requested, 1, 100000, 'credits');
    const src = { transfer: 'manual_transfer', cash: 'manual_cash', usdt: 'manual_usdt' }[t.method];
    const adj = await adjustCredits(c, { resellerId: t.reseller_id, amount: credits, source: src, externalRef: `transfer:${t.id}`, actorId: req.user.id,
      note: `Aviso ${t.method} ${t.reference ?? ''} $${t.amount_ars ?? '-'} ${req.body?.note ?? ''}`.trim() });
    await c.query(`update transfer_reports set status='approved', credits_granted=$1, resolved_by=$2, resolved_at=now(), resolution_note=$3 where id=$4`, [credits, req.user.id, req.body?.note ?? null, t.id]);
    return { approved: true, credits, balance: adj.balance };
  }));
  app.post('/api/owner/transfer-reports/:id/reject', async (req) => {
    let r;
    try {
      r = await q(`update transfer_reports set status='rejected', resolved_by=$1, resolved_at=now(), resolution_note=$2 where id=$3 and status='pending' returning id`, [req.user.id, req.body?.note ?? null, req.params.id]);
    } catch (err) {
      if (err.code === '22P02') throw new HttpError(404, 'report_not_pending', 'Aviso inexistente o ya resuelto');
      throw err;
    }
    if (!r.rowCount) throw new HttpError(404, 'report_not_pending', 'Aviso inexistente o ya resuelto');
    return { rejected: true };
  });

  // ---------- Packs para Mercado Pago ----------
  app.get('/api/owner/packs', async () => (await q('select * from credit_packs order by sort_order, credits')).rows);
  app.post('/api/owner/packs', async (req) => {
    const b = req.body ?? {};
    const name = String(b.name ?? '').trim().slice(0, 120);
    if (!name) throw new HttpError(400, 'name_required', 'Ingresá el nombre del pack');
    const credits = intIn(b.credits, 1, 100000, 'credits');
    const priceArs = Number(b.priceArs);
    if (!Number.isFinite(priceArs) || priceArs <= 0) throw new HttpError(400, 'invalid_price', 'El precio debe ser mayor a 0');
    const sortOrder = b.sortOrder === undefined || b.sortOrder === null || b.sortOrder === '' ? 0 : intIn(b.sortOrder, -10000, 10000, 'sortOrder');
    const tier = b.tier && String(b.tier).trim() ? String(b.tier).trim().slice(0, 60) : null;
    const r = await q(`insert into credit_packs (name, tier, credits, price_ars, active, sort_order) values ($1,$2,$3,$4,coalesce($5,true),$6) returning *`,
      [name, tier, credits, priceArs, b.active === undefined ? true : Boolean(b.active), sortOrder]);
    return r.rows[0];
  });
  app.patch('/api/owner/packs/:id', async (req) => {
    const b = req.body ?? {};
    const sets = [], params = [];
    const add = (col, v) => { params.push(v); sets.push(`${col}=$${params.length}`); };
    if (b.name !== undefined) {
      const name = String(b.name ?? '').trim().slice(0, 120);
      if (!name) throw new HttpError(400, 'name_required', 'El nombre del pack no puede quedar vacío');
      add('name', name);
    }
    if (b.tier !== undefined) add('tier', b.tier && String(b.tier).trim() ? String(b.tier).trim().slice(0, 60) : null);
    if (b.credits !== undefined) add('credits', intIn(b.credits, 1, 100000, 'credits'));
    if (b.priceArs !== undefined) {
      const priceArs = Number(b.priceArs);
      if (!Number.isFinite(priceArs) || priceArs <= 0) throw new HttpError(400, 'invalid_price', 'El precio debe ser mayor a 0');
      add('price_ars', priceArs);
    }
    if (b.active !== undefined) add('active', Boolean(b.active));
    if (b.sortOrder !== undefined) add('sort_order', intIn(b.sortOrder, -10000, 10000, 'sortOrder'));
    if (!sets.length) throw new HttpError(400, 'nothing_to_update', 'Nada para actualizar');
    params.push(req.params.id);
    let r;
    try { r = await q(`update credit_packs set ${sets.join(', ')} where id=$${params.length} returning *`, params); }
    catch (err) { if (err.code === '22P02') throw new HttpError(404, 'pack_not_found', 'Pack no encontrado'); throw err; }
    if (!r.rowCount) throw new HttpError(404, 'pack_not_found', 'Pack no encontrado');
    return r.rows[0];
  });

  // ---------- Clientes directos (sin costo de créditos) ----------
  app.post('/api/owner/customers', async (req) => createCustomer(req.user, req.body ?? {}));
  app.get('/api/owner/customers', async (req) => listCustomers({ parentId: req.query.resellerId ?? null, filter: req.query.filter ?? 'all', search: req.query.search, limit: req.query.limit, offset: req.query.offset }));
  app.get('/api/owner/customers/:id', async (req) => ({ ...customerView(await getCustomer(req.user, req.params.id)), screens: await activeScreensNamed(req.params.id), devices: await listDevices(req.params.id) }));
  app.post('/api/owner/customers/:id/devices/:deviceId/revoke', async (req) => { await getCustomer(req.user, req.params.id); return revokeDevice(req.params.id, req.params.deviceId); });
  app.post('/api/owner/customers/:id/renew', async (req) => renewCustomer(req.user, req.params.id, req.body ?? {}));
  app.patch('/api/owner/customers/:id', async (req) => updateCustomer(req.user, req.params.id, req.body ?? {}));
  app.post('/api/owner/customers/:id/reset-password', async (req) => resetCustomerPassword(req.user, req.params.id, req.body?.password));
  app.post('/api/owner/customers/:id/release-screens', async (req) => { await getCustomer(req.user, req.params.id); await releaseAllScreens(req.params.id); return { released: true }; });

  app.get('/api/owner/customers/:id/whatsapp', async (req) => ({ whatsapp: await fichaFor(req.user, req.params.id) }));
  app.post('/api/owner/pair', async (req) => {
    const { code, customerId } = req.body ?? {};
    await getCustomer(req.user, customerId);
    return activatePairing(code, customerId, `owner:${req.user.id}`);
  });

  // ---------- Ajustes del negocio ----------
  app.get('/api/owner/settings', async () => getSettings(true));
  app.put('/api/owner/settings', async (req) => updateSettings(req.body ?? {}));

  // ---------- Contenido central ----------
  app.post('/api/owner/catalog/import', { bodyLimit: 50 * 1024 * 1024 }, async (req, reply) => {
    const r = await importM3U(req.body ?? {});
    if (r?.async) reply.code(202);
    return r;
  });
  app.post('/api/owner/catalog/xtream/inspect', async (req) => inspectXtream(req.body ?? {}));
  app.post('/api/owner/catalog/xtream/import', async (req, reply) => {
    const r = await importXtream(req.body ?? {});
    if (r?.async) reply.code(202);
    return r;
  });
  app.post('/api/owner/catalog/scan-offline', async (req, reply) => {
    const r = await scanCatalogOffline(req.body ?? {});
    if (r?.async) reply.code(202);
    return r;
  });
  app.get('/api/owner/catalog/import-jobs/active', async () => ({ job: getActiveImportJob() }));
  app.get('/api/owner/catalog/import-jobs/:id', async (req) => getImportJob(req.params.id));
  app.post('/api/owner/catalog/import-jobs/:id/cancel', async (req) => cancelImportJob(req.params.id));
  app.post('/api/owner/catalog/import-jobs/:id/dismiss', async (req) => dismissImportJob(req.params.id));
  app.get('/api/owner/catalog/categories', async () => (await q(`select c.*, count(i.id) as items from catalog_categories c left join catalog_items i on i.category_id=c.id group by c.id order by c.type, c.sort_order, c.name`)).rows);
  app.post('/api/owner/catalog/categories', async (req) => createCatalogCategory(req.body ?? {}));
  app.patch('/api/owner/catalog/categories/:id', async (req) => updateCatalogCategory(req.params.id, req.body ?? {}));
  app.post('/api/owner/catalog/categories/:id/merge', async (req) => mergeCatalogCategories(req.params.id, req.body?.targetCategoryId));
  app.delete('/api/owner/catalog/categories/:id', async (req) => deleteCatalogCategory(req.params.id));
  app.get('/api/owner/catalog/items', async (req, reply) => {
    const res = await listCatalogItems({
      search: req.query.search ?? '',
      categoryId: req.query.categoryId ?? '',
      type: req.query.type ?? '',
      status: req.query.status ?? '',
      limit: req.query.limit,
      offset: req.query.offset,
    });
    reply.header('X-Total-Count', String(res.total));
    if (req.query.paged === '1' || req.query.paged === 'true') return res;
    return res.items;
  });
  app.get('/api/owner/catalog/check-duplicate', async (req) => checkCatalogDuplicate({
    type: req.query.type || 'live',
    title: req.query.title || '',
    sourceUrl: req.query.sourceUrl || '',
    metadata: {
      series: req.query.series || undefined,
      season: req.query.season ? Number(req.query.season) : undefined,
      episode: req.query.episode ? Number(req.query.episode) : undefined,
      year: req.query.year || undefined,
    },
  }));
  app.post('/api/owner/catalog/check-online', async (req) => checkCatalogOnline(req.body ?? {}));
  app.post('/api/owner/catalog/items', async (req) => createCatalogItem(req.body ?? {}));
  app.post('/api/owner/catalog/items/move', async (req) => moveCatalogItems(req.body ?? {}));
  app.post('/api/owner/catalog/items/bulk-status', async (req) => bulkUpdateCatalogItems(req.body ?? {}));
  app.post('/api/owner/catalog/items/bulk-delete', async (req) => bulkDeleteCatalogItems(req.body ?? {}));
  app.post('/api/owner/catalog/items/:id/enrich', async (req) => enrichCatalogItem(req.params.id, { force: req.body?.force !== false }));
  app.post('/api/owner/catalog/enrich', async (req) => enrichCatalogBatch(req.body ?? {}));
  app.patch('/api/owner/catalog/items/:id', async (req) => updateCatalogItem(req.params.id, req.body ?? {}));
  app.delete('/api/owner/catalog/items', async (req) => {
    const src = { ...(req.query ?? {}), ...(req.body ?? {}) };
    const inc = src.includeCategories === true || src.includeCategories === 'true' || src.includeCategories === '1';
    return clearCatalogItems({ type: src.type || null, categoryId: src.categoryId || null, includeCategories: inc });
  });
  app.delete('/api/owner/catalog/items/:id', async (req) => deleteCatalogItem(req.params.id));

  // ---------- App y avisos ----------
  app.get('/api/owner/app-versions', async () => (await q('select * from app_versions order by version_code desc')).rows);
  app.post('/api/owner/app-versions', async (req) => {
    const b = req.body ?? {};
    const versionName = String(b.versionName ?? '').trim().slice(0, 40);
    const apkUrl = String(b.apkUrl ?? '').trim();
    if (!versionName) throw new HttpError(400, 'version_name_required', 'Ingresá el nombre de versión');
    if (!/^https?:\/\/.+/i.test(apkUrl)) throw new HttpError(400, 'invalid_apk_url', 'La URL del APK debe empezar con http:// o https://');
    const r = await q(`insert into app_versions (version_code, version_name, apk_url, notes, mandatory) values ($1,$2,$3,$4,coalesce($5,false)) returning *`,
      [intIn(b.versionCode, 1, 1e9, 'versionCode'), versionName, apkUrl, b.notes ?? null, b.mandatory]);
    return r.rows[0];
  });
  app.get('/api/owner/announcements', async () => (await q('select * from announcements order by created_at desc limit 100')).rows);
  app.post('/api/owner/announcements', async (req) => {
    const b = req.body ?? {};
    const message = String(b.message ?? '').trim().slice(0, 300);
    if (!message) throw new HttpError(400, 'message_required', 'Falta el mensaje');
    const startsAt = b.startsAt ? parseDateBound(b.startsAt) : null;
    const endsAt = b.endsAt ? parseDateBound(b.endsAt) : null;
    return (await q(`insert into announcements (message, starts_at, ends_at) values ($1, coalesce($2, now()), $3) returning *`, [message, startsAt, endsAt])).rows[0];
  });
  app.patch('/api/owner/announcements/:id', async (req) => {
    const b = req.body ?? {};
    const endsAt = b.endsAt !== undefined ? (b.endsAt ? parseDateBound(b.endsAt) : null) : undefined;
    try {
      const r = await q(
        `update announcements set active=coalesce($1,active), message=coalesce($2,message), ends_at=case when $3::boolean then $4 else ends_at end where id=$5 returning *`,
        [b.active, b.message, endsAt !== undefined, endsAt ?? null, req.params.id],
      );
      if (!r.rowCount) throw new HttpError(404, 'announcement_not_found', 'Aviso no encontrado');
      return r.rows[0];
    } catch (err) {
      if (err.code === '22P02') throw new HttpError(404, 'announcement_not_found', 'Aviso no encontrado');
      throw err;
    }
  });
}
