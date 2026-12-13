// Prueba integral contra un servidor corriendo (BASE_URL). Uso: npm run test:smoke
// Crea datos de prueba con prefijo "t<timestamp>"; usar en una base de pruebas.
import assert from 'node:assert/strict';
import http from 'node:http';
import { pool } from '../src/db.js';
import { redis } from '../src/redis.js';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:8090';
const P = 't' + Date.now().toString(36);
const OWNER_USER = process.env.OWNER_USER, OWNER_PASS = process.env.OWNER_PASS, INTERNAL = process.env.INTERNAL_API_KEY;
let passed = 0;

async function call(method, path, { token, body, headers = {}, redirect = 'follow' } = {}) {
  const res = await fetch(BASE + path, {
    method, redirect,
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, headers: res.headers };
}
async function step(name, fn) { await fn(); passed++; console.log('✔', name); }
async function solveCaptcha(headers = {}) {
  const r = await call('GET', '/api/captcha', { headers });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.captchaId && String(r.body.image).startsWith('data:image/svg+xml;base64,'));
  const answer = await redis.get(`captcha:${r.body.captchaId}`);
  assert.ok(answer, 'captcha guardado en Redis');
  return { captchaId: r.body.captchaId, captchaAnswer: answer };
}

const owner = (await call('POST', '/api/staff/login', { body: { username: OWNER_USER, password: OWNER_PASS, ...(await solveCaptcha()) } })).body.token;
assert.ok(owner, 'login owner');

let reseller, resellerId, demo, monthly, pack;
await step('Owner crea revendedor y le carga 10 créditos (transferencia con comprobante)', async () => {
  const r = await call('POST', '/api/owner/resellers', { token: owner, body: { username: `${P}rev`, password: 'clave123', displayName: 'Rev Test' } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); resellerId = r.body.id;
  const noNote = await call('POST', '/api/owner/credits', { token: owner, body: { resellerId, amount: 10, source: 'manual_transfer' } });
  assert.equal(noNote.status, 400);
  const c = await call('POST', '/api/owner/credits', { token: owner, body: { resellerId, amount: 10, source: 'manual_transfer', note: 'Transferencia BBVA #123' } });
  assert.equal(c.body.balance, 10);
  reseller = (await call('POST', '/api/staff/login', { body: { username: `${P}rev`, password: 'clave123', ...(await solveCaptcha()) } })).body.token;
});

await step('Revendedor crea demo de 1 h (no descuenta créditos) con ficha de WhatsApp', async () => {
  const r = await call('POST', '/api/reseller/customers', { token: reseller, body: { username: `${P}demo`, kind: 'demo', demoHours: 1, maxScreens: 1 } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); demo = r.body;
  assert.equal(r.body.customer.subscription.isDemo, true);
  assert.ok(r.body.whatsapp.includes('Vence') && r.body.whatsapp.includes(r.body.password));
  assert.ok(Math.abs(r.body.customer.subscription.remainingHours - 1) < 0.05);
  const me = await call('GET', '/api/reseller/me', { token: reseller });
  assert.equal(me.body.creditBalance, 10); assert.equal(me.body.demos.today, 1);
});

await step('Demo de 3 h rechazada (solo 1 h y 2 h)', async () => {
  const r = await call('POST', '/api/reseller/customers', { token: reseller, body: { username: `${P}demo3`, kind: 'demo', demoHours: 3 } });
  assert.equal(r.status, 400);
});

await step('Cupo anti-abuso: con límite 2/día la 3ra demo se rechaza', async () => {
  await call('PATCH', `/api/owner/resellers/${resellerId}`, { token: owner, body: { dailyDemoLimit: 2 } });
  assert.equal((await call('POST', '/api/reseller/customers', { token: reseller, body: { username: `${P}demo2`, kind: 'demo', demoHours: 2 } })).status, 200);
  const r = await call('POST', '/api/reseller/customers', { token: reseller, body: { username: `${P}demo4`, kind: 'demo', demoHours: 1 } });
  assert.equal(r.status, 429); assert.equal(r.body.error, 'demo_limit_reached');
});

await step('Cuenta mensual 2 pantallas descuenta 1 crédito y queda en el ledger con el cliente', async () => {
  const r = await call('POST', '/api/reseller/customers', { token: reseller, body: { username: `${P}mes`, password: 'tele2024', kind: 'monthly', months: 1, maxScreens: 2 } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); monthly = r.body.customer;
  assert.equal(r.body.creditBalance, 9);
  const days = (new Date(monthly.subscription.expiresAt) - Date.now()) / 86400000;
  assert.ok(days > 29.9 && days <= 30);
  const l = await call('GET', '/api/reseller/ledger', { token: reseller });
  assert.equal(l.body[0].customer, `${P}mes`); assert.equal(l.body[0].amount, -1); assert.equal(l.body[0].source, 'spend_new');
});

await step('Usuario repetido rechazado sin cobrar', async () => {
  const r = await call('POST', '/api/reseller/customers', { token: reseller, body: { username: `${P}mes`, kind: 'monthly' } });
  assert.equal(r.status, 409);
  assert.equal((await call('GET', '/api/reseller/me', { token: reseller })).body.creditBalance, 9);
});

await step('Conversión en 1 clic: demo -> mes completo (1 crédito, mismo usuario)', async () => {
  const r = await call('POST', `/api/reseller/customers/${demo.customer.id}/renew`, { token: reseller, body: {} });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.converted, true); assert.equal(r.body.creditBalance, 8);
  assert.equal(r.body.customer.subscription.isDemo, false);
  assert.ok(r.body.customer.subscription.remainingHours > 719);
});

await step('Renovación de cuenta vigente suma 30 días al vencimiento actual', async () => {
  const r = await call('POST', `/api/reseller/customers/${monthly.id}/renew`, { token: reseller, body: { months: 1 } });
  const days = (new Date(r.body.customer.subscription.expiresAt) - Date.now()) / 86400000;
  assert.ok(days > 59.9 && days <= 60, String(days)); assert.equal(r.body.creditBalance, 7);
});

await step('Etapa 1: cambiar pantallas sin renovar, Owner 12m + 1m = 13m y fecha manual solo Owner', async () => {
  const o12 = await call('POST', '/api/owner/customers', { token: owner, body: { username: `${P}anual`, kind: 'monthly', months: 12, maxScreens: 1 } });
  assert.equal(o12.status, 200, JSON.stringify(o12.body));
  const exp12 = o12.body.customer.subscription.expiresAt;
  assert.ok((new Date(exp12) - Date.now()) / 86400000 > 359.9, '12 meses iniciales');

  // Cambiar pantallas sin renovar (Owner) y comprobar que vencimiento no cambia
  const sc = await call('PATCH', `/api/owner/customers/${o12.body.customer.id}`, { token: owner, body: { maxScreens: 3 } });
  assert.equal(sc.status, 200); assert.equal(sc.body.subscription.maxScreens, 3);
  assert.equal(sc.body.subscription.expiresAt, exp12);

  // Sumar 1 mes a 12 meses -> debe quedar en ~390 días (13 meses), conservando 3 pantallas
  const r13 = await call('POST', `/api/owner/customers/${o12.body.customer.id}/renew`, { token: owner, body: { months: 1 } });
  assert.equal(r13.status, 200);
  const days13 = (new Date(r13.body.customer.subscription.expiresAt) - Date.now()) / 86400000;
  assert.ok(days13 > 389.9 && days13 <= 390.5, `esperado ~390 días, dio ${days13}`);
  assert.equal(r13.body.customer.subscription.maxScreens, 3);

  // Owner ajusta fecha manual
  const customIso = new Date(Date.now() + 45 * 86400000).toISOString();
  const man = await call('PATCH', `/api/owner/customers/${o12.body.customer.id}`, { token: owner, body: { expiresAt: customIso } });
  assert.equal(man.status, 200);
  assert.ok(Math.abs(new Date(man.body.subscription.expiresAt) - new Date(customIso)) < 2000);

  // Revendedor cambia pantallas de su cliente sin gastar créditos, pero NO puede editar fecha manual
  const balBefore = (await call('GET', '/api/reseller/me', { token: reseller })).body.creditBalance;
  const rsc = await call('PATCH', `/api/reseller/customers/${monthly.id}`, { token: reseller, body: { maxScreens: 3 } });
  assert.equal(rsc.status, 200); assert.equal(rsc.body.subscription.maxScreens, 3);
  assert.equal((await call('GET', '/api/reseller/me', { token: reseller })).body.creditBalance, balBefore);
  await call('PATCH', `/api/reseller/customers/${monthly.id}`, { token: reseller, body: { maxScreens: 2 } });
  const rExpForbidden = await call('PATCH', `/api/reseller/customers/${monthly.id}`, { token: reseller, body: { expiresAt: customIso } });
  assert.equal(rExpForbidden.status, 403);
});

await step('Etapa 3: pantallas sin recargo de créditos (1-3 pantallas = 1 crédito/mes, >3 rechazado)', async () => {
  // Aunque en settings hubiera recargo heredado, 3 pantallas siempre cuestan 1 crédito por mes
  await call('PUT', '/api/owner/settings', { token: owner, body: { credit_cost_by_screens: { 1: 1, 2: 2, 3: 3 } } });
  const before = (await call('GET', '/api/reseller/me', { token: reseller })).body.creditBalance;
  const r3 = await call('POST', '/api/reseller/customers', { token: reseller, body: { username: `${P}tres`, kind: 'monthly', months: 1, maxScreens: 3 } });
  assert.equal(r3.status, 200, JSON.stringify(r3.body));
  assert.equal(r3.body.creditBalance, before - 1, '3 pantallas debe descontar solo 1 crédito');
  const r4 = await call('POST', '/api/reseller/customers', { token: reseller, body: { username: `${P}cuatro`, kind: 'monthly', months: 1, maxScreens: 4 } });
  assert.equal(r4.status, 400, 'máximo 3 pantallas');
  // Reponer el crédito usado para no alterar los pasos siguientes
  await call('POST', '/api/owner/credits', { token: owner, body: { resellerId, amount: 1, source: 'manual_adjust', note: 'Restauro test etapa 3' } });
  await call('PUT', '/api/owner/settings', { token: owner, body: { credit_cost_by_screens: { 1: 1, 2: 1, 3: 1 } } });
});

await step('Etapa 4: Owner edita plantilla WhatsApp y aplica a todos los revendedores', async () => {
  const customTpl = '✨ BIENVENIDO A {marca}\nUsuario: {usuario}\nClave: {clave}\nPantallas: {pantallas}\nVence: {vencimiento}\nApp: {apk_url}';
  const saved = await call('PUT', '/api/owner/settings', { token: owner, body: { whatsapp_template: customTpl } });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const f = await call('GET', `/api/reseller/customers/${monthly.id}/whatsapp`, { token: reseller });
  assert.equal(f.status, 200);
  assert.ok(f.body.whatsapp.includes('✨ BIENVENIDO A'), f.body.whatsapp);
  assert.ok(f.body.whatsapp.includes(`Usuario: ${P}mes`), f.body.whatsapp);
  // Restaurar plantilla por defecto para pruebas restantes
  await call('PUT', '/api/owner/settings', { token: owner, body: { whatsapp_template: '' } });
});

await step('Sin saldo: no permite crear cuentas mensuales', async () => {
  await call('POST', '/api/owner/credits', { token: owner, body: { resellerId, amount: -7, source: 'manual_adjust', note: 'Test vaciado' } });
  const r = await call('POST', '/api/reseller/customers', { token: reseller, body: { username: `${P}sinsaldo`, kind: 'monthly' } });
  assert.equal(r.status, 409); assert.equal(r.body.error, 'insufficient_credits');
  const u = await pool.query('select 1 from users where username=$1', [`${P}sinsaldo`]);
  assert.equal(u.rowCount, 0, 'no debe quedar el cliente creado');
  await call('POST', '/api/owner/credits', { token: owner, body: { resellerId, amount: 7, source: 'manual_adjust', note: 'Test restauro' } });
});

await step('Ledger inalterable: UPDATE y DELETE fallan en la base', async () => {
  await assert.rejects(pool.query('update credit_ledger set amount=999 where reseller_id=$1', [resellerId]), /inalterable/);
  await assert.rejects(pool.query('delete from credit_ledger where reseller_id=$1', [resellerId]), /inalterable/);
});

let items;
await step('Owner importa lista M3U central; la app recibe el catálogo SIN URLs de origen', async () => {
  const m3u = `#EXTM3U
#EXTINF:-1 tvg-id="tv1" tvg-logo="https://logo/1.png" group-title="${P} Noticias",Canal Uno
https://origen.example.com/live/${P}/1.m3u8
#EXTINF:-1 tvg-logo="https://logo/2.png" group-title="${P} Deportes",Canal Dos
https://origen.example.com/live/${P}/2.m3u8
#EXTINF:-1 group-title="${P} Series" type="series",Mi Serie S01E02
https://origen.example.com/series/${P}/s1e2.mp4
#EXTINF:-1 group-title="${P} Series" type="series",Mi Serie S01E01
https://origen.example.com/series/${P}/s1e1.mp4`;
  const r = await call('POST', '/api/owner/catalog/import', { token: owner, body: { m3uText: m3u, strictType: false } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.inserted, 4);
  const again = await call('POST', '/api/owner/catalog/import', { token: owner, body: { m3uText: m3u, strictType: false } });
  assert.equal(again.body.updated, 4);
  items = (await call('GET', `/api/owner/catalog/items?search=${encodeURIComponent('canal')}`, { token: owner })).body.filter((i) => i.source_url.includes(P));
});

let tv, tv2, tv3;
await step('Vinculación TV con código de 6 dígitos ingresado por el revendedor', async () => {
  const start = await call('POST', '/api/device/pair/start', { body: { fingerprint: `${P}-tv-1`, name: 'Samsung living', platform: 'tizen' } });
  assert.match(start.body.display, /^\d{3}-\d{3}$/);
  assert.equal((await call('GET', `/api/device/pair/poll?code=${start.body.code}&secret=${start.body.pollSecret}`)).body.status, 'pending');
  const act = await call('POST', '/api/reseller/pair', { token: reseller, body: { code: start.body.display, customerId: monthly.id } });
  assert.equal(act.status, 200, JSON.stringify(act.body));
  const poll = await call('GET', `/api/device/pair/poll?code=${start.body.code}&secret=${start.body.pollSecret}`);
  assert.equal(poll.body.status, 'activated'); tv = poll.body.token;
  assert.equal((await call('GET', `/api/device/pair/poll?code=${start.body.code}&secret=${start.body.pollSecret}`)).body.status, 'expired', 'el código es de un solo uso');
});

await step('Vinculación desde el celular del cliente (/activar con usuario y clave)', async () => {
  const start = await call('POST', '/api/device/pair/start', { body: { fingerprint: `${P}-tv-2`, name: 'LG cuarto', platform: 'webos' } });
  const act = await call('POST', '/api/pair/activate', { body: { code: start.body.code, username: `${P}mes`, password: 'tele2024', ...(await solveCaptcha()) } });
  assert.equal(act.status, 200, JSON.stringify(act.body));
  tv2 = (await call('GET', `/api/device/pair/poll?code=${start.body.code}&secret=${start.body.pollSecret}`)).body.token;
  assert.ok(tv2);
  tv3 = (await call('POST', '/api/device/login', { body: { username: `${P}mes`, password: 'tele2024', fingerprint: `${P}-cel-3`, name: 'Moto G', platform: 'android' } })).body.token;
  assert.ok(tv3);
});

await step('Catálogo del cliente: sin source_url y series agrupadas por temporada', async () => {
  const cat = await call('GET', '/api/catalog', { token: tv });
  assert.equal(cat.status, 200);
  assert.ok(!JSON.stringify(cat.body).includes('origen.example.com'), 'no debe filtrarse la URL de origen');
  const series = await call('GET', '/api/catalog?type=series', { token: tv });
  const mine = series.body.find((c) => c.name === `${P} Series`);
  assert.deepEqual(mine.series[0].seasons[0].episodes.map((e) => e.episode), [1, 2]);
});

await step('Etapa 7: /api/home entrega liveChannels, movies y series separados y sin source_url', async () => {
  const mv = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'movie', title: `${P} Peli Home`, sourceUrl: `https://origen.example.com/vod/${P}/homepeli.mp4`, categoryName: `${P} Accion` },
  });
  assert.equal(mv.status, 200);
  const h = await call('GET', '/api/home', { token: tv });
  assert.equal(h.status, 200, JSON.stringify(h.body));
  assert.ok(!JSON.stringify(h.body).includes('origen.example.com'), 'home nunca debe exponer source_url');
  assert.ok(Array.isArray(h.body.liveChannels) && h.body.liveChannels.every((x) => x.type === 'live'));
  assert.ok(Array.isArray(h.body.movies) && h.body.movies.some((x) => x.title === `${P} Peli Home`) && h.body.movies.every((x) => x.type === 'movie'));
  assert.ok(Array.isArray(h.body.series) && h.body.series.some((s) => s.title === 'Mi Serie' && Array.isArray(s.seasons)));
  await call('DELETE', `/api/owner/catalog/categories/${mv.body.category_id}`, { token: owner });
});

let ticketUrl;
await step('Tope 2 pantallas: 2 equipos reproducen, el 3ro recibe "Límite alcanzado (2 de 2...)"', async () => {
  const a = await call('POST', '/api/play', { token: tv, body: { itemId: items[0].id } });
  assert.equal(a.status, 200, JSON.stringify(a.body)); ticketUrl = a.body.streamUrl;
  assert.equal((await call('POST', '/api/play', { token: tv2, body: { itemId: items[1].id } })).status, 200);
  const c = await call('POST', '/api/play', { token: tv3, body: { itemId: items[0].id } });
  assert.equal(c.status, 409); assert.match(c.body.message, /Límite alcanzado \(2 de 2 pantallas en uso\)/);
  assert.equal((await call('POST', '/api/heartbeat', { token: tv, body: {} })).body.ok, true);
});

await step('Concurrencia: 5 equipos dan Play a la vez en cuenta de 2 pantallas -> entran exactamente 2', async () => {
  await call('POST', `/api/reseller/customers/${monthly.id}/release-screens`, { token: reseller });
  const extra = [];
  for (const n of [4, 5]) extra.push((await call('POST', '/api/device/login', { body: { username: `${P}mes`, password: 'tele2024', fingerprint: `${P}-dev-${n}`, name: `Dev ${n}` } })).body.token);
  const res = await Promise.all([tv, tv2, tv3, ...extra].map((t) => call('POST', '/api/play', { token: t, body: { itemId: items[0].id } })));
  assert.equal(res.filter((r) => r.status === 200).length, 2, res.map((r) => r.status).join(','));
  await call('POST', `/api/reseller/customers/${monthly.id}/release-screens`, { token: reseller });
  const a = await call('POST', '/api/play', { token: tv, body: { itemId: items[0].id } });
  ticketUrl = a.body.streamUrl;
  await call('POST', '/api/play', { token: tv2, body: { itemId: items[1].id } });
});

await step('Enlace temporal redirige al origen; ticket inventado da 410', async () => {
  const r = await call('GET', new URL(ticketUrl).pathname, { redirect: 'manual' });
  assert.equal(r.status, 302); assert.ok(r.headers.get('location').includes('origen.example.com'));
  assert.equal((await call('GET', '/s/inventado', { redirect: 'manual' })).status, 410);
});

await step('"Liberar pantallas" del revendedor destraba al instante', async () => {
  await call('POST', `/api/reseller/customers/${monthly.id}/release-screens`, { token: reseller });
  assert.equal((await call('GET', new URL(ticketUrl).pathname, { redirect: 'manual' })).status, 409, 'el ticket viejo deja de servir');
  assert.equal((await call('POST', '/api/play', { token: tv3, body: { itemId: items[0].id } })).status, 200);
});

await step('Stop libera el cupo de ese equipo', async () => {
  await call('POST', '/api/stop', { token: tv3 });
  assert.equal((await call('POST', '/api/play', { token: tv, body: { itemId: items[0].id } })).status, 200);
});

await step('Canal en mantenimiento (oculto) no se puede reproducir', async () => {
  await call('PATCH', `/api/owner/catalog/items/${items[1].id}`, { token: owner, body: { hidden: true } });
  assert.equal((await call('POST', '/api/play', { token: tv, body: { itemId: items[1].id } })).status, 404);
});

await step('Alta, edición y baja de canal individual (con validación de URL y duplicados)', async () => {
  const badUrl = await call('POST', '/api/owner/catalog/items', { token: owner, body: { title: 'Malo', sourceUrl: 'ftp://invalido/x.m3u8', categoryName: `${P} Manual` } });
  assert.equal(badUrl.status, 400);
  const created = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'live', title: `${P} Canal Individual`, sourceUrl: `https://origen.example.com/live/${P}/manual.m3u8`, categoryName: `${P} Manual`, logoUrl: 'https://logo/m.png', featured: true },
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  assert.equal(created.body.category_name, `${P} Manual`);
  const dup = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'live', title: 'Duplicado', sourceUrl: `https://origen.example.com/live/${P}/manual.m3u8`, categoryName: `${P} Manual` },
  });
  assert.equal(dup.status, 409); assert.equal(dup.body.error, 'source_url_taken');
  const edited = await call('PATCH', `/api/owner/catalog/items/${created.body.id}`, {
    token: owner, body: { title: `${P} Canal Editado`, logoUrl: null },
  });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  assert.equal(edited.body.title, `${P} Canal Editado`);
  assert.equal(edited.body.logo_url, null);
  assert.equal((await call('PUT', `/api/favorites/${created.body.id}`, { token: tv })).status, 200);
  const catBefore = await call('GET', '/api/catalog?type=live', { token: tv });
  assert.ok(JSON.stringify(catBefore.body).includes(`${P} Canal Editado`));
  assert.ok(!JSON.stringify(catBefore.body).includes('manual.m3u8'));
  const del = await call('DELETE', `/api/owner/catalog/items/${created.body.id}`, { token: owner });
  assert.equal(del.status, 200, JSON.stringify(del.body)); assert.equal(del.body.deleted, true);
  assert.equal((await call('DELETE', `/api/owner/catalog/items/${created.body.id}`, { token: owner })).status, 404);
  assert.equal((await call('POST', '/api/play', { token: tv, body: { itemId: created.body.id } })).status, 404);
  const catAfter = await call('GET', '/api/catalog?type=live', { token: tv });
  assert.ok(!JSON.stringify(catAfter.body).includes(`${P} Canal Editado`));
});

await step('Eliminar categoría (con sus canales) y vaciar canales en lote', async () => {
  const c1 = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'live', title: `${P} CatBorrar 1`, sourceUrl: `https://origen.example.com/live/${P}/cb1.m3u8`, categoryName: `${P} CatBorrar` },
  });
  const c2 = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'live', title: `${P} CatBorrar 2`, sourceUrl: `https://origen.example.com/live/${P}/cb2.m3u8`, categoryId: c1.body.category_id },
  });
  assert.equal(c2.status, 200);
  const byCat = await call('GET', `/api/owner/catalog/items?categoryId=${c1.body.category_id}`, { token: owner });
  assert.equal(byCat.body.length, 2, 'debe listar los 2 canales de TV de la categoría');
  const delCat = await call('DELETE', `/api/owner/catalog/categories/${c1.body.category_id}`, { token: owner });
  assert.equal(delCat.status, 200, JSON.stringify(delCat.body));
  assert.equal(delCat.body.deleted, true); assert.equal(delCat.body.deletedItems, 2);
  assert.equal((await call('DELETE', `/api/owner/catalog/categories/${c1.body.category_id}`, { token: owner })).status, 404);
  assert.equal((await call('GET', `/api/owner/catalog/items?categoryId=${c1.body.category_id}`, { token: owner })).body.length, 0);

  const b1 = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'movie', title: `${P} Bulk 1`, sourceUrl: `https://origen.example.com/vod/${P}/b1.mp4`, categoryName: `${P} BulkCat` },
  });
  const b2 = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'movie', title: `${P} Bulk 2`, sourceUrl: `https://origen.example.com/vod/${P}/b2.mp4`, categoryId: b1.body.category_id },
  });
  assert.equal(b2.status, 200);
  const clr = await call('DELETE', `/api/owner/catalog/items?categoryId=${b1.body.category_id}&includeCategories=true`, { token: owner });
  assert.equal(clr.status, 200, JSON.stringify(clr.body));
  assert.equal(clr.body.deletedItems, 2); assert.equal(clr.body.deletedCategories, 1);
});

await step('Etapa 2 y 6: crear categoría manual, importar M3U en categoría nueva sin mezclar TV/Películas y mover canales', async () => {
  const newCat = await call('POST', '/api/owner/catalog/categories', { token: owner, body: { name: `${P} Destino TV`, type: 'live' } });
  assert.equal(newCat.status, 200, JSON.stringify(newCat.body));
  const dupCat = await call('POST', '/api/owner/catalog/categories', { token: owner, body: { name: `${P} Destino TV`, type: 'live' } });
  assert.equal(dupCat.status, 409);

  // Importar M3U con URL .mp4 y /movie/ como TV en vivo (strictType=true por defecto) en categoría nueva
  const m3uLiveCine = `#EXTM3U
#EXTINF:-1 group-title="Ignorado",Canal Cine 24/7
https://origen.example.com/movie/${P}/canal_cine247.mp4
#EXTINF:-1 group-title="Ignorado",Canal Serie 24/7
https://origen.example.com/series/${P}/canal_serie247.m3u8`;
  const imp = await call('POST', '/api/owner/catalog/import', {
    token: owner,
    body: { m3uText: m3uLiveCine, defaultType: 'live', categoryName: `${P} Cine TV`, forceCategory: true },
  });
  assert.equal(imp.status, 200, JSON.stringify(imp.body)); assert.equal(imp.body.inserted, 2);

  // Verificar separación estricta: aparecen en live, NO en movie ni series
  const liveCat = await call('GET', '/api/catalog?type=live', { token: tv });
  const movieCat = await call('GET', '/api/catalog?type=movie', { token: tv });
  const seriesCat = await call('GET', '/api/catalog?type=series', { token: tv });
  assert.ok(JSON.stringify(liveCat.body).includes('Canal Cine 24/7'), 'Canal Cine 24/7 debe estar en TV en vivo');
  assert.ok(JSON.stringify(liveCat.body).includes('Canal Serie 24/7'), 'Canal Serie 24/7 debe estar en TV en vivo');
  assert.ok(!JSON.stringify(movieCat.body).includes('Canal Cine 24/7'), 'Canal TV con .mp4 NO debe mezclarse en Películas');
  assert.ok(!JSON.stringify(seriesCat.body).includes('Canal Serie 24/7'), 'Canal TV con /series/ NO debe mezclarse en Series');

  // Mover ambos canales en lote a la categoría creada manualmente
  const imported = (await call('GET', `/api/owner/catalog/items?search=${encodeURIComponent('24/7')}`, { token: owner })).body.filter((i) => i.source_url.includes(P));
  assert.equal(imported.length, 2);
  const moved = await call('POST', '/api/owner/catalog/items/move', {
    token: owner,
    body: { itemIds: imported.map((i) => i.id), categoryId: newCat.body.id },
  });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.equal(moved.body.moved, 2);
  assert.equal((await call('GET', `/api/owner/catalog/items?categoryId=${newCat.body.id}`, { token: owner })).body.length, 2);

  // Mover 1 canal a una categoría nueva de Películas -> cambia tipo a movie automáticamente
  const mvMovie = await call('POST', '/api/owner/catalog/items/move', {
    token: owner,
    body: { itemIds: [imported[0].id], categoryName: `${P} Pelis Movidas`, type: 'movie' },
  });
  assert.equal(mvMovie.status, 200, JSON.stringify(mvMovie.body));
  assert.equal(mvMovie.body.type, 'movie');
  const movieAfter = await call('GET', '/api/catalog?type=movie', { token: tv });
  assert.ok(JSON.stringify(movieAfter.body).includes('Canal Cine 24/7'));
  // Limpiar categorías de prueba
  await call('DELETE', `/api/owner/catalog/categories/${newCat.body.id}`, { token: owner });
  await call('DELETE', `/api/owner/catalog/categories/${mvMovie.body.categoryId}`, { token: owner });
});

await step('Revendedor suspendido con política "pausar toda su red" corta el servicio; al reactivar vuelve', async () => {
  await call('PATCH', `/api/owner/resellers/${resellerId}`, { token: owner, body: { status: 'paused', suspendPolicy: 'pause_network' } });
  const r = await call('POST', '/api/play', { token: tv, body: { itemId: items[0].id } });
  assert.equal(r.status, 403); assert.equal(r.body.error, 'reseller_suspended');
  assert.equal((await call('POST', '/api/reseller/customers', { token: reseller, body: { username: `${P}x`, kind: 'demo' } })).status, 403, 'pausado no crea');
  await call('PATCH', `/api/owner/resellers/${resellerId}`, { token: owner, body: { suspendPolicy: 'keep_clients' } });
  assert.equal((await call('POST', '/api/play', { token: tv, body: { itemId: items[0].id } })).status, 200, 'keep_clients mantiene activos a los clientes');
  await call('PATCH', `/api/owner/resellers/${resellerId}`, { token: owner, body: { status: 'active' } });
});

await step('Suscripción vencida: Play rechazado con mensaje claro', async () => {
  await pool.query(`update subscriptions set expires_at = now() - interval '1 minute' where customer_id=$1`, [monthly.id]);
  const r = await call('POST', '/api/play', { token: tv, body: { itemId: items[0].id } });
  assert.equal(r.status, 403); assert.equal(r.body.error, 'expired');
  assert.equal((await call('POST', '/api/heartbeat', { token: tv, body: {} })).body.ok, false);
  await pool.query(`update subscriptions set expires_at = now() + interval '50 hours' where customer_id=$1`, [monthly.id]);
});

await step('Pestaña "Por vencer en 72 hs"', async () => {
  const r = await call('GET', '/api/reseller/customers?filter=expiring72h', { token: reseller });
  assert.deepEqual(r.body.map((c) => c.username), [`${P}mes`]);
});

await step('Mercado Pago: pago aprobado acredita el pack una sola vez; contracargo descuenta', async () => {
  pack = (await call('POST', '/api/owner/packs', { token: owner, body: { name: `${P} Pack Inicial`, tier: 'inicial', credits: 10, priceArs: 30000 } })).body;
  const ext = `pack:${pack.id}:res:${resellerId}:abc123`;
  const before = (await call('GET', '/api/reseller/me', { token: reseller })).body.creditBalance;
  const noKey = await call('POST', '/api/internal/mp/payment', { body: { paymentId: 1 } });
  assert.equal(noKey.status, 401);
  const pay = { paymentId: `${P}999`, status: 'approved', externalReference: ext, transactionAmount: 30000, currencyId: 'ARS' };
  const r1 = await call('POST', '/api/internal/mp/payment', { headers: { 'x-internal-key': INTERNAL }, body: pay });
  assert.equal(r1.body.action, 'credited', JSON.stringify(r1.body)); assert.equal(r1.body.balance, before + 10);
  const r2 = await call('POST', '/api/internal/mp/payment', { headers: { 'x-internal-key': INTERNAL }, body: pay });
  assert.equal(r2.body.action, 'duplicate'); assert.equal(r2.body.balance, before + 10);
  const cheap = await call('POST', '/api/internal/mp/payment', { headers: { 'x-internal-key': INTERNAL }, body: { ...pay, paymentId: `${P}1000`, transactionAmount: 100 } });
  assert.equal(cheap.body.action, 'rejected');
  const cb = await call('POST', '/api/internal/mp/payment', { headers: { 'x-internal-key': INTERNAL }, body: { ...pay, status: 'charged_back' } });
  assert.equal(cb.body.action, 'debited'); assert.equal(cb.body.balance, before);
});

await step('Aviso de transferencia del revendedor -> Owner aprueba -> créditos', async () => {
  const rep = await call('POST', '/api/reseller/transfer-reports', { token: reseller, body: { method: 'transfer', amountArs: 15000, reference: 'Op 555', creditsRequested: 5 } });
  const before = (await call('GET', '/api/reseller/me', { token: reseller })).body.creditBalance;
  const ok = await call('POST', `/api/owner/transfer-reports/${rep.body.id}/approve`, { token: owner, body: {} });
  assert.equal(ok.body.balance, before + 5);
  assert.equal((await call('POST', `/api/owner/transfer-reports/${rep.body.id}/approve`, { token: owner, body: {} })).status, 404, 'no se aprueba dos veces');
});

await step('Resumen interno y salud para Sim', async () => {
  const s = await call('GET', '/api/internal/summary', { headers: { 'x-internal-key': INTERNAL } });
  assert.equal(s.status, 200); assert.ok(s.body.expiring72h.some((c) => c.username === `${P}mes`));
  const h = await call('GET', '/api/internal/health', { headers: { 'x-internal-key': INTERNAL } });
  assert.equal(h.body.ok, true);
});

await step('Fuerza bruta de códigos: bloqueo tras 20 intentos fallidos', async () => {
  let last;
  for (let i = 0; i < 22; i++) last = await call('POST', '/api/pair/activate', { body: { code: '000000', username: `${P}mes`, password: 'tele2024' }, headers: { 'x-forwarded-for': '10.9.9.9' } });
  assert.ok([429].includes(last.status), `status ${last.status}`);
});

await step('Etapa 5: Web App (/tv) deshabilitada temporalmente y redirige a descarga APK', async () => {
  const tvPage = await call('GET', '/tv/');
  assert.equal(tvPage.status, 200);
  assert.ok(String(tvPage.body).includes('/apk/AstralTV.apk'), 'debe ofrecer descarga de APK');
  assert.ok(!String(tvPage.body).includes('hls.min.js'), 'no debe cargar el reproductor web');
  const rootTv = await call('GET', '/', { headers: { 'user-agent': 'SmartTV Tizen' }, redirect: 'manual' });
  assert.equal(rootTv.status, 302);
  assert.equal(rootTv.headers.get('location'), '/panel/');
});

await step('Etapa 12: enriquecimiento automático TMDB (portada, sinopsis, año, puntuación y reparto)', async () => {
  const { cleanTitleForSearch } = await import('../src/services/tmdb.js');
  assert.deepEqual(cleanTitleForSearch('The Matrix (1999) 1080p LAT [HD]'), { query: 'The Matrix', year: '1999' });
  assert.deepEqual(cleanTitleForSearch('Breaking Bad S01E02 720p DUAL'), { query: 'Breaking Bad', year: null });

  const mov = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'movie', title: 'The Matrix (1999) 1080p LAT', sourceUrl: `https://origen.example.com/vod/${P}/matrix.mp4`, categoryName: `${P} Ciencia Ficcion` },
  });
  assert.equal(mov.status, 200, JSON.stringify(mov.body));

  // Sin clave configurada devuelve 400 claro
  const noKey = await call('POST', `/api/owner/catalog/items/${mov.body.id}/enrich`, { token: owner, body: {} });
  assert.equal(noKey.status, 400); assert.equal(noKey.body.error, 'tmdb_not_configured');

  // Si hay servidor mock TMDB (TMDB_BASE_URL local en pruebas), validar enriquecimiento completo end-to-end
  if (process.env.TMDB_BASE_URL && process.env.TMDB_BASE_URL.includes('127.0.0.1')) {
    await call('PUT', '/api/owner/settings', { token: owner, body: { tmdb_api_key: 'mock-free-key-123' } });
    const enr = await call('POST', `/api/owner/catalog/items/${mov.body.id}/enrich`, { token: owner, body: { force: true } });
    assert.equal(enr.status, 200, JSON.stringify(enr.body));
    assert.equal(enr.body.found, true);
    assert.ok(enr.body.item.logo_url.includes('image.tmdb.org/t/p/w500/matrix.jpg'), enr.body.item.logo_url);
    assert.ok(enr.body.item.metadata.overview.includes('realidad simulada'));
    assert.deepEqual(enr.body.item.metadata.cast, ['Keanu Reeves', 'Laurence Fishburne', 'Carrie-Anne Moss']);
    assert.equal(enr.body.item.metadata.year, '1999');
    assert.equal(enr.body.item.metadata.rating, '8.7');

    // Verificar que la app recibe portada, sinopsis y reparto en /api/catalog y /api/home
    const h = await call('GET', '/api/home', { token: tv });
    const mHome = h.body.movies.find((x) => x.id === mov.body.id);
    assert.ok(mHome && mHome.metadata.overview.includes('realidad simulada'), JSON.stringify(mHome));
    assert.ok(mHome.metadata.cast.includes('Keanu Reeves'));

    // Probar lote sobre una segunda película sin portada
    const mov2 = await call('POST', '/api/owner/catalog/items', {
      token: owner,
      body: { type: 'movie', title: 'Inception 4K', sourceUrl: `https://origen.example.com/vod/${P}/inception.mp4`, categoryId: mov.body.category_id },
    });
    assert.equal(mov2.status, 200);
    const batch = await call('POST', '/api/owner/catalog/enrich', { token: owner, body: { type: 'movie', force: true, limit: 10 } });
    assert.equal(batch.status, 200, JSON.stringify(batch.body));
    assert.ok(batch.body.enriched >= 1, JSON.stringify(batch.body));

    await call('PUT', '/api/owner/settings', { token: owner, body: { tmdb_api_key: '' } });
  }
  await call('DELETE', `/api/owner/catalog/categories/${mov.body.category_id}`, { token: owner });
});

await step('Verificación y omisión de duplicados (M3U + alta individual) y mover todos por filtro', async () => {
  // Cargar 1 película y 1 capítulo de serie
  const m1 = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'movie', title: 'Matrix (1999)', sourceUrl: `https://origen.example.com/vod/${P}/dup_m1.mp4`, categoryName: `${P} DupPelis` },
  });
  assert.equal(m1.status, 200);
  const s1 = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'series', title: 'Dark S01E01', sourceUrl: `https://origen.example.com/series/${P}/dark1.mp4`, categoryName: `${P} DupSeries` },
  });
  assert.equal(s1.status, 200);

  // Endpoint check-duplicate reconoce variante "Matrix 1080p LAT" como duplicado, pero NO "Matrix Reloaded"
  const chkDup = await call('GET', `/api/owner/catalog/check-duplicate?type=movie&title=${encodeURIComponent('Matrix 1080p LAT')}`, { token: owner });
  assert.equal(chkDup.status, 200); assert.equal(chkDup.body.exists, true);
  const chkNew = await call('GET', `/api/owner/catalog/check-duplicate?type=movie&title=${encodeURIComponent('Matrix Reloaded')}`, { token: owner });
  assert.equal(chkNew.status, 200); assert.equal(chkNew.body.exists, false);

  // Alta individual con skipDuplicates=true omite en vez de duplicar
  const skippedSingle = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'movie', title: 'Matrix 1080p LAT', sourceUrl: `https://origen.example.com/vod/${P}/dup_m1_otra_url.mp4`, categoryId: m1.body.category_id, skipDuplicates: true },
  });
  assert.equal(skippedSingle.status, 200); assert.equal(skippedSingle.body.skipped, true);

  // Import M3U con skipDuplicates=true: omite Matrix repetida y Dark S01E01 repetido, inserta Dark S01E02 y película nueva (y omite duplicado interno del mismo M3U)
  const m3uDupPelis = `#EXTM3U
#EXTINF:-1,Matrix (1999) 4K DUAL
https://origen.example.com/vod/${P}/matrix_dup_a.mp4
#EXTINF:-1,Interestelar (2014)
https://origen.example.com/vod/${P}/inter1.mp4
#EXTINF:-1,Interestelar 1080p LAT
https://origen.example.com/vod/${P}/inter2.mp4`;
  const impPelis = await call('POST', '/api/owner/catalog/import', {
    token: owner,
    body: { m3uText: m3uDupPelis, defaultType: 'movie', categoryId: m1.body.category_id, forceCategory: true, skipDuplicates: true },
  });
  assert.equal(impPelis.status, 200, JSON.stringify(impPelis.body));
  assert.equal(impPelis.body.inserted, 1, 'solo Interestelar debe insertarse');
  assert.equal(impPelis.body.skipped, 2, 'Matrix + duplicado interno de Interestelar deben omitirse');

  const m3uDupSeries = `#EXTM3U
#EXTINF:-1,Dark S01E01 1080p
https://origen.example.com/series/${P}/dark1_otro.mp4
#EXTINF:-1,Dark S01E02
https://origen.example.com/series/${P}/dark2.mp4`;
  const impSeries = await call('POST', '/api/owner/catalog/import', {
    token: owner,
    body: { m3uText: m3uDupSeries, defaultType: 'series', categoryId: s1.body.category_id, forceCategory: true, skipDuplicates: true },
  });
  assert.equal(impSeries.status, 200, JSON.stringify(impSeries.body));
  assert.equal(impSeries.body.inserted, 1); assert.equal(impSeries.body.skipped, 1);

  // Mover TODOS por filtro (categoría entera) a nueva categoría
  const mvFilter = await call('POST', '/api/owner/catalog/items/move', {
    token: owner,
    body: { filter: { categoryId: m1.body.category_id }, categoryName: `${P} Pelis Movidas Filtro`, type: 'movie' },
  });
  assert.equal(mvFilter.status, 200, JSON.stringify(mvFilter.body));
  assert.equal(mvFilter.body.moved, 2);

  // Limpiar categorías de prueba
  await call('DELETE', `/api/owner/catalog/categories/${m1.body.category_id}`, { token: owner });
  await call('DELETE', `/api/owner/catalog/categories/${mvFilter.body.categoryId}`, { token: owner });
  await call('DELETE', `/api/owner/catalog/categories/${s1.body.category_id}`, { token: owner });
});

await step('Sesión del panel: inactividad de 10 min (Redis), ping keepalive y revocación en logout', async () => {
  const lg = await call('POST', '/api/staff/login', { body: { username: OWNER_USER, password: OWNER_PASS, ...(await solveCaptcha()) } });
  assert.equal(lg.status, 200);
  assert.equal(lg.body.idleTimeoutSeconds, 600);
  const tok = lg.body.token;
  const payload = JSON.parse(Buffer.from(tok.split('.')[1], 'base64url').toString());
  assert.ok(payload.jti, 'JWT de staff debe incluir jti');

  const ping = await call('POST', '/api/staff/ping', { token: tok });
  assert.equal(ping.status, 200); assert.equal(ping.body.ok, true);

  // Simular que pasaron 10 minutos de inactividad borrando la clave de sesión en Redis
  await redis.del(`staff:sess:${payload.jti}`);
  const afterIdle = await call('GET', '/api/owner/me', { token: tok });
  assert.equal(afterIdle.status, 401);
  assert.equal(afterIdle.body.error, 'session_expired');

  // Login nuevo + logout explícito revoca inmediatamente el token en el servidor
  const lg2 = await call('POST', '/api/staff/login', { body: { username: OWNER_USER, password: OWNER_PASS, ...(await solveCaptcha()) } });
  const tok2 = lg2.body.token;
  const out = await call('POST', '/api/staff/logout', { token: tok2 });
  assert.equal(out.status, 200);
  const afterLogout = await call('GET', '/api/owner/me', { token: tok2 });
  assert.equal(afterLogout.status, 401);
});

// Servidor mock local para probar verificador online y Xtream Codes sin depender de Internet
let flakyHits = 0;
let strictInFlight = 0;
const mockServer = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  if (u.pathname === '/live/ok.m3u8' || u.pathname === '/live/xuser/xpass/101.m3u8') {
    res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
    res.end('#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:6.0,\nseg1.ts\n');
    return;
  }
  if (u.pathname === '/live/no-range.m3u8') {
    if (req.headers.range) { res.writeHead(403); res.end('No range on HLS'); return; }
    res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
    res.end('\uFEFF#EXTM3U\n#EXTINF:6.0,\nseg1.ts\n');
    return;
  }
  if (u.pathname === '/live/chrome-only.m3u8') {
    if (!String(req.headers['user-agent'] || '').includes('Chrome')) { res.writeHead(403); res.end('Blocked UA'); return; }
    res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
    res.end('#EXTM3U\n#EXTINF:6.0,\nseg1.ts\n');
    return;
  }
  if (u.pathname === '/live/flaky503.m3u8') {
    flakyHits++;
    if (flakyHits === 1) { res.writeHead(503); res.end('Busy'); return; }
    res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
    res.end('#EXTM3U\n#EXTINF:6.0,\nseg1.ts\n');
    return;
  }
  if (u.pathname === '/live/ts-in-m3u8.m3u8') {
    const buf = Buffer.alloc(512, 0x47);
    res.writeHead(200, { 'content-type': 'video/mp2t' });
    res.end(buf);
    return;
  }
  if (/^\/live\/strictuser\/strictpass\/\d+\.m3u8$/.test(u.pathname)) {
    strictInFlight++;
    const overloaded = strictInFlight > 1;
    setTimeout(() => {
      strictInFlight--;
      if (overloaded) { res.writeHead(403); res.end('max_connections=1 exceeded'); return; }
      res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
      res.end('#EXTM3U\n#EXTINF:6.0,\nseg1.ts\n');
    }, 40);
    return;
  }
  if (u.pathname === '/live/html.m3u8') {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><html><body>Error 404</body></html>');
    return;
  }
  if (u.pathname === '/live/dead.m3u8' || u.pathname === '/live/xuser/xpass/102.m3u8') {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
    return;
  }
  if (u.pathname === '/movie/ok.mp4' || u.pathname === '/movie/xuser/xpass/201.mp4' || u.pathname === '/series/xuser/xpass/301.mp4' || u.pathname === '/series/xuser/xpass/302.mp4') {
    const buf = Buffer.alloc(1024, 0x47);
    res.writeHead(req.headers.range ? 206 : 200, { 'content-type': 'video/mp4', 'content-length': String(buf.length) });
    res.end(buf);
    return;
  }
  if (u.pathname === '/player_api.php') {
    const user = u.searchParams.get('username');
    const pass = u.searchParams.get('password');
    const action = u.searchParams.get('action');
    if (user !== 'xuser' || pass !== 'xpass') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ user_info: { auth: 0 } }));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    if (!action) {
      res.end(JSON.stringify({ user_info: { auth: 1, status: 'Active', exp_date: String(Math.floor(Date.now() / 1000) + 86400 * 30), max_connections: '2', active_cons: '0' } }));
      return;
    }
    if (action === 'get_live_categories') {
      res.end(JSON.stringify([{ category_id: '10', category_name: `${P} Xtream TV` }]));
      return;
    }
    if (action === 'get_live_streams') {
      res.end(JSON.stringify([
        { stream_id: 101, name: `${P} XTV Online`, stream_icon: 'https://img.example.com/xtv.png', epg_channel_id: 'xtv1', category_id: '10' },
        { stream_id: 102, name: `${P} XTV Caido`, stream_icon: '', epg_channel_id: '', category_id: '10' },
      ]));
      return;
    }
    if (action === 'get_vod_categories') {
      res.end(JSON.stringify([
        { category_id: '20', category_name: `${P} Xtream Accion` },
        { category_id: '21', category_name: `${P} Xtream Comedia` },
      ]));
      return;
    }
    if (action === 'get_vod_streams') {
      const cid = u.searchParams.get('category_id');
      const all = [
        { stream_id: 201, name: `${P} XMovie Online`, stream_icon: 'https://img.example.com/xm.jpg', container_extension: 'mp4', rating_5based: 4.2, category_id: '20' },
        { stream_id: 202, name: `${P} XMovie Otra`, stream_icon: '', container_extension: 'mp4', rating_5based: 3.5, category_id: '21' },
      ];
      res.end(JSON.stringify(cid ? all.filter((x) => x.category_id === cid) : all));
      return;
    }
    if (action === 'get_series_categories') {
      res.end(JSON.stringify([{ category_id: '30', category_name: `${P} Xtream Series` }]));
      return;
    }
    if (action === 'get_series') {
      res.end(JSON.stringify([{ series_id: 500, name: `${P} XShow`, cover: 'https://img.example.com/xs.jpg', plot: 'Sinopsis Xtream', cast: 'Actor Uno, Actor Dos', genre: 'Drama, Sci-Fi', releaseDate: '2025-05-01', rating: '8.7', category_id: '30' }]));
      return;
    }
    if (action === 'get_series_info') {
      res.end(JSON.stringify({
        info: { name: `${P} XShow`, cover: 'https://img.example.com/xs.jpg', plot: 'Sinopsis Xtream', cast: 'Actor Uno, Actor Dos', genre: 'Drama, Sci-Fi', releaseDate: '2025-05-01', rating: '8.7' },
        episodes: {
          1: [
            { id: '301', episode_num: 1, season: 1, title: 'Piloto', container_extension: 'mp4' },
            { id: '302', episode_num: 2, season: 1, title: 'Segundo', container_extension: 'mp4' },
          ],
        },
      }));
      return;
    }
  }
  res.writeHead(404); res.end('nope');
});

await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
const MOCK_URL = `http://127.0.0.1:${mockServer.address().port}`;

await step('Verificador online: prueba individual, bloquea caídos al crear y omite caídos en M3U', async () => {
  const okM3u = await call('POST', '/api/owner/catalog/check-online', { token: owner, body: { sourceUrl: `${MOCK_URL}/live/ok.m3u8` } });
  assert.equal(okM3u.status, 200); assert.equal(okM3u.body.online, true);

  const okMp4 = await call('POST', '/api/owner/catalog/check-online', { token: owner, body: { sourceUrl: `${MOCK_URL}/movie/ok.mp4` } });
  assert.equal(okMp4.status, 200); assert.equal(okMp4.body.online, true);

  const dead = await call('POST', '/api/owner/catalog/check-online', { token: owner, body: { sourceUrl: `${MOCK_URL}/live/dead.m3u8` } });
  assert.equal(dead.status, 200); assert.equal(dead.body.online, false); assert.equal(dead.body.status, 404);

  const htmlFake = await call('POST', '/api/owner/catalog/check-online', { token: owner, body: { sourceUrl: `${MOCK_URL}/live/html.m3u8` } });
  assert.equal(htmlFake.status, 200); assert.equal(htmlFake.body.online, false);

  // Alta individual con verifyOnline=true rechaza caído (422) y acepta online (200)
  const rej = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'live', title: `${P} Canal Caido`, sourceUrl: `${MOCK_URL}/live/dead.m3u8`, categoryName: `${P} Verif`, verifyOnline: true },
  });
  assert.equal(rej.status, 422); assert.equal(rej.body.error, 'stream_offline');

  const acc = await call('POST', '/api/owner/catalog/items', {
    token: owner,
    body: { type: 'live', title: `${P} Canal Vivo`, sourceUrl: `${MOCK_URL}/live/ok.m3u8`, categoryName: `${P} Verif`, verifyOnline: true },
  });
  assert.equal(acc.status, 200, JSON.stringify(acc.body)); assert.equal(acc.body.onlineCheck.online, true);

  // Verificar por itemId un contenido ya cargado
  const byId = await call('POST', '/api/owner/catalog/check-online', { token: owner, body: { itemId: acc.body.id } });
  assert.equal(byId.status, 200); assert.equal(byId.body.online, true);

  // Import M3U con verifyOnline=true: 1 online entra, 2 caídos (404 y HTML) se omiten
  const m3uMix = `#EXTM3U
#EXTINF:-1,Peli Viva ${P}
${MOCK_URL}/movie/ok.mp4
#EXTINF:-1,Peli Caida 404
${MOCK_URL}/live/dead.m3u8
#EXTINF:-1,Peli HTML Falsa
${MOCK_URL}/live/html.m3u8`;
  const imp = await call('POST', '/api/owner/catalog/import', {
    token: owner,
    body: { m3uText: m3uMix, defaultType: 'movie', categoryName: `${P} VerifPelis`, forceCategory: true, verifyOnline: true, skipDuplicates: true },
  });
  assert.equal(imp.status, 200, JSON.stringify(imp.body));
  assert.equal(imp.body.inserted, 1);
  assert.equal(imp.body.offline, 2);
  assert.equal(imp.body.offlineSamples.length, 2);

  await call('DELETE', `/api/owner/catalog/categories/${acc.body.category_id}`, { token: owner });
  const cats = (await call('GET', '/api/owner/catalog/categories', { token: owner })).body;
  const vp = cats.find((c) => c.name === `${P} VerifPelis`);
  if (vp) await call('DELETE', `/api/owner/catalog/categories/${vp.id}`, { token: owner });
});

await step('Xtream Codes: inspect, credenciales malas, import TV/Películas/Series con verificador online sin filtrar credenciales', async () => {
  const badAuth = await call('POST', '/api/owner/catalog/xtream/inspect', {
    token: owner,
    body: { serverUrl: MOCK_URL, username: 'xuser', password: 'wrong', type: 'live' },
  });
  assert.equal(badAuth.status, 401);

  const insp = await call('POST', '/api/owner/catalog/xtream/inspect', {
    token: owner,
    body: { serverUrl: MOCK_URL, username: 'xuser', password: 'xpass', type: 'movie' },
  });
  assert.equal(insp.status, 200, JSON.stringify(insp.body));
  assert.equal(insp.body.account.status, 'Active');
  assert.equal(insp.body.categories.length, 2);

  // Import TV en vivo con verifyOnline=true: 101 online entra, 102 caído (404) se omite
  const impLive = await call('POST', '/api/owner/catalog/xtream/import', {
    token: owner,
    body: { serverUrl: MOCK_URL, username: 'xuser', password: 'xpass', type: 'live', liveFormat: 'm3u8', verifyOnline: true, skipDuplicates: true },
  });
  assert.equal(impLive.status, 200, JSON.stringify(impLive.body));
  assert.equal(impLive.body.inserted, 1);
  assert.equal(impLive.body.offline, 1);

  // Import Películas filtrando solo categoría 20
  const impVod = await call('POST', '/api/owner/catalog/xtream/import', {
    token: owner,
    body: { serverUrl: MOCK_URL, username: 'xuser', password: 'xpass', type: 'movie', xtreamCategoryId: '20', verifyOnline: true, skipDuplicates: true },
  });
  assert.equal(impVod.status, 200, JSON.stringify(impVod.body));
  assert.equal(impVod.body.inserted, 1);

  // Import Series: crea 2 episodios con sinopsis, reparto y año desde Xtream
  const impSer = await call('POST', '/api/owner/catalog/xtream/import', {
    token: owner,
    body: { serverUrl: MOCK_URL, username: 'xuser', password: 'xpass', type: 'series', verifyOnline: true, skipDuplicates: true },
  });
  assert.equal(impSer.status, 200, JSON.stringify(impSer.body));
  assert.equal(impSer.body.inserted, 2);

  // Verificar que los clientes ven la serie con metadatos y NUNCA ven xpass/source_url
  const devTok = (await call('POST', '/api/device/login', { body: { username: `${P}mes`, password: 'tele2024', fingerprint: 'dev-xtream-check' } })).body.token;
  const serCat = await call('GET', '/api/catalog?type=series', { token: devTok });
  assert.equal(serCat.status, 200);
  const raw = JSON.stringify(serCat.body);
  assert.ok(raw.includes(`${P} XShow`) && raw.includes('Sinopsis Xtream') && raw.includes('Actor Uno'));
  assert.ok(!raw.includes('xpass') && !raw.includes('source_url'), 'nunca deben exponerse credenciales Xtream al cliente');

  // Limpiar categorías Xtream de prueba
  const cats = (await call('GET', '/api/owner/catalog/categories', { token: owner })).body;
  for (const name of [`${P} Xtream TV`, `${P} Xtream Accion`, `${P} Xtream Series`]) {
    const c = cats.find((x) => x.name === name);
    if (c) await call('DELETE', `/api/owner/catalog/categories/${c.id}`, { token: owner });
  }
});

await step('Importación masiva (>500 enlaces) con verificación online en segundo plano por tandas y progreso en vivo', async () => {
  const lines = ['#EXTM3U'];
  for (let i = 1; i <= 520; i++) {
    lines.push(`#EXTINF:-1,Canal Masivo ${P} #${i}`);
    lines.push(`${MOCK_URL}/live/ok.m3u8?n=${i}`);
  }
  for (let i = 1; i <= 80; i++) {
    lines.push(`#EXTINF:-1,Canal Caido Masivo ${P} #${i}`);
    lines.push(`${MOCK_URL}/live/dead.m3u8?n=${i}`);
  }
  const start = await call('POST', '/api/owner/catalog/import', {
    token: owner,
    body: {
      m3uText: lines.join('\n'),
      defaultType: 'live',
      categoryName: `${P} Masivo600`,
      forceCategory: true,
      verifyOnline: true,
      skipDuplicates: true,
    },
  });
  assert.equal(start.status, 202, JSON.stringify(start.body));
  assert.equal(start.body.async, true);
  assert.equal(start.body.job.toCheck, 600);

  let job = start.body.job;
  const deadline = Date.now() + 30000;
  while (job.status === 'running' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 150));
    const poll = await call('GET', `/api/owner/catalog/import-jobs/${job.id}`, { token: owner });
    assert.equal(poll.status, 200);
    job = poll.body;
  }
  assert.equal(job.status, 'done', JSON.stringify(job));
  assert.equal(job.inserted, 520, JSON.stringify(job));
  assert.equal(job.offline, 80, JSON.stringify(job));
  assert.equal(job.checked, 600, JSON.stringify(job));
  assert.equal(job.percent, 100);

  const act = await call('GET', '/api/owner/catalog/import-jobs/active', { token: owner });
  assert.equal(act.status, 200); assert.equal(act.body.job?.id, job.id);
  await call('POST', `/api/owner/catalog/import-jobs/${job.id}/dismiss`, { token: owner });

  const cats = (await call('GET', '/api/owner/catalog/categories', { token: owner })).body;
  const mc = cats.find((c) => c.name === `${P} Masivo600`);
  assert.ok(mc && Number(mc.items) === 520, JSON.stringify(mc));
  await call('DELETE', `/api/owner/catalog/categories/${mc.id}`, { token: owner });
});

await step('Precisión verificador online: sin Range en HLS, fallback UA, reintento 503, TS en .m3u8 y límite max_connections=1', async () => {
  for (const path of ['/live/no-range.m3u8', '/live/chrome-only.m3u8', '/live/flaky503.m3u8', '/live/ts-in-m3u8.m3u8']) {
    const r = await call('POST', '/api/owner/catalog/check-online', { token: owner, body: { sourceUrl: `${MOCK_URL}${path}` } });
    assert.equal(r.status, 200, path);
    assert.equal(r.body.online, true, `debió detectar ONLINE ${path}: ${JSON.stringify(r.body)}`);
  }

  // Lote de 8 canales contra servidor con max_connections=1: deben pasar los 8 sin falsos 403
  const lines = ['#EXTM3U'];
  for (let i = 1; i <= 8; i++) {
    lines.push(`#EXTINF:-1,Strict ${P} #${i}`);
    lines.push(`${MOCK_URL}/live/strictuser/strictpass/${i}.m3u8`);
  }
  const impStrict = await call('POST', '/api/owner/catalog/import', {
    token: owner,
    body: { m3uText: lines.join('\n'), defaultType: 'live', categoryName: `${P} Strict1`, forceCategory: true, verifyOnline: true, skipDuplicates: true },
  });
  assert.equal(impStrict.status, 200, JSON.stringify(impStrict.body));
  assert.equal(impStrict.body.inserted, 8, `todos deben dar online con 1 conexión/host: ${JSON.stringify(impStrict.body)}`);
  assert.equal(impStrict.body.offline, 0);

  const cats = (await call('GET', '/api/owner/catalog/categories', { token: owner })).body;
  const sc = cats.find((c) => c.name === `${P} Strict1`);
  if (sc) await call('DELETE', `/api/owner/catalog/categories/${sc.id}`, { token: owner });
});

await step('Seguridad: robots.txt, cabeceras HTTP, CAPTCHA de un solo uso, honeypot, bloqueo por usuario y ticket único por equipo', async () => {
  const rob = await call('GET', '/robots.txt');
  assert.equal(rob.status, 200);
  assert.ok(String(rob.body).includes('Disallow: /'));

  const hdrs = (await call('GET', '/api/health', { headers: { 'x-forwarded-proto': 'https' } })).headers;
  assert.equal(hdrs.get('x-content-type-options'), 'nosniff');
  assert.equal(hdrs.get('x-frame-options'), 'DENY');
  assert.equal(hdrs.get('cross-origin-opener-policy'), 'same-origin');
  assert.equal(hdrs.get('x-robots-tag'), 'noindex, nofollow');
  assert.ok(hdrs.get('permissions-policy')?.includes('camera=()'));
  assert.ok(hdrs.get('strict-transport-security')?.includes('max-age='));

  const secHdr = (n) => ({ 'cf-connecting-ip': `203.0.113.${n}`, 'x-forwarded-for': `203.0.113.${n}` });

  // CAPTCHA: falta -> 400; incorrecto -> 400 y se quema (no permite reutilizarlo ni con la respuesta real)
  const noCap = await call('POST', '/api/staff/login', { body: { username: OWNER_USER, password: OWNER_PASS }, headers: secHdr(1) });
  assert.equal(noCap.status, 400); assert.equal(noCap.body.error, 'captcha_required');

  const cap = await call('GET', '/api/captcha', { headers: secHdr(2) });
  assert.equal(cap.status, 200);
  assert.ok(!('code' in cap.body) && !('answer' in cap.body), 'no debe filtrar la respuesta');
  const realAns = await redis.get(`captcha:${cap.body.captchaId}`);
  const wrongCap = await call('POST', '/api/staff/login', {
    body: { username: OWNER_USER, password: OWNER_PASS, captchaId: cap.body.captchaId, captchaAnswer: '00000' },
    headers: secHdr(2),
  });
  assert.equal(wrongCap.status, 400); assert.equal(wrongCap.body.error, 'captcha_invalid');
  const replayCap = await call('POST', '/api/staff/login', {
    body: { username: OWNER_USER, password: OWNER_PASS, captchaId: cap.body.captchaId, captchaAnswer: realAns },
    headers: secHdr(2),
  });
  assert.equal(replayCap.status, 400); assert.equal(replayCap.body.error, 'captcha_expired');

  // Honeypot anti-bots
  const hp = await call('POST', '/api/staff/login', {
    body: { username: OWNER_USER, password: OWNER_PASS, website: 'https://bot.example', ...(await solveCaptcha(secHdr(3))) },
    headers: secHdr(3),
  });
  assert.equal(hp.status, 400); assert.equal(hp.body.error, 'bot_detected');

  // Bloqueo por usuario tras 5 intentos fallidos incluso rotando de IP
  const lockUser = `${P}lockuser`;
  for (let i = 1; i <= 5; i++) {
    const h = secHdr(10 + i);
    const fail = await call('POST', '/api/staff/login', {
      body: { username: lockUser, password: 'wrongpassword', ...(await solveCaptcha(h)) },
      headers: h,
    });
    assert.equal(fail.status, 401, `intento ${i}: ${JSON.stringify(fail.body)}`);
  }
  const locked = await call('POST', '/api/staff/login', {
    body: { username: lockUser, password: 'wrongpassword', ...(await solveCaptcha(secHdr(99))) },
    headers: secHdr(99),
  });
  assert.equal(locked.status, 429, JSON.stringify(locked.body));
  assert.equal(locked.body.error, 'account_locked');
  await redis.del(`lock:staff:user:${lockUser}`, `fail:staff:user:${lockUser}`);

  // Clave de revendedor exige mínimo 8 caracteres
  const weakRev = await call('POST', '/api/owner/resellers', { token: owner, body: { username: `${P}weakrev`, password: '123456' } });
  assert.equal(weakRev.status, 400);

  // /api/play revoca el ticket anterior del mismo equipo al pedir un stream nuevo
  const p1 = await call('POST', '/api/play', { token: tv, body: { itemId: items[0].id } });
  assert.equal(p1.status, 200);
  assert.equal((await call('GET', new URL(p1.body.streamUrl).pathname, { redirect: 'manual' })).status, 302);
  const p2 = await call('POST', '/api/play', { token: tv, body: { itemId: items[0].id } });
  assert.equal(p2.status, 200);
  assert.equal((await call('GET', new URL(p1.body.streamUrl).pathname, { redirect: 'manual' })).status, 410, 'el ticket previo del mismo equipo debe revocarse');
  assert.equal((await call('GET', new URL(p2.body.streamUrl).pathname, { redirect: 'manual' })).status, 302);
});

mockServer.close();
console.log(`\n${passed} pruebas OK`);
await pool.end();
redis.disconnect();
