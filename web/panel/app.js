// Panel web Owner + Revendedor. JavaScript sin compilación: se sirve tal cual desde /panel/.
const TZ = 'America/Argentina/Buenos_Aires';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtDate = (d) => (d ? new Date(d).toLocaleString('es-AR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const fmtDay = (d) => (d ? new Date(d).toLocaleDateString('es-AR', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit' }) : '-');
const money = (n) => (n == null || n === '' ? '-' : '$' + Number(n).toLocaleString('es-AR', { maximumFractionDigits: 2 }));
const plural = (n, a, b) => `${n} ${Number(n) === 1 ? a : b}`;
const nf = (v) => Number(v || 0).toLocaleString('es-AR');

function toARInput(iso) {
  if (!iso) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
}
const fromARInput = (val) => (val ? new Date(`${val}:00-03:00`).toISOString() : null);

const SOURCES = {
  mercadopago: 'Compra Mercado Pago', mp_refund: 'Devolución / contracargo MP', manual_transfer: 'Carga por transferencia',
  manual_cash: 'Carga en efectivo', manual_usdt: 'Carga en USDT', manual_adjust: 'Ajuste manual', bonus: 'Bonificación',
  spend_new: 'Alta de cliente', spend_renew: 'Renovación', spend_convert: 'Demo → mes completo',
};
const METHODS = { transfer: 'Transferencia', cash: 'Efectivo', usdt: 'USDT' };
const RSTATUS = { active: ['Activo', 'ok'], paused: ['Pausado', 'warn'], blocked: ['Bloqueado', 'bad'] };
const TYPES = { live: 'TV en vivo', movie: 'Películas', series: 'Series' };

const NAV_ICONS = {
  inicio: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/></svg>',
  revendedores: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="7" r="4"/><path d="M2 21v-2a4 4 0 014-4h6a4 4 0 014 4v2"/><path d="M16 3.13a4 4 0 010 7.75"/><path d="M22 21v-2a4 4 0 00-3-3.87"/></svg>',
  clientes: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3"/></svg>',
  transferencias: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 10h14l-4-4"/><path d="M17 14H3l4 4"/></svg>',
  movimientos: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  contenido: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="3"/><polygon points="10 9 16 12 10 15 10 9" fill="currentColor" stroke="none"/></svg>',
  packs: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>',
  app: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="2" width="12" height="20" rx="2"/><circle cx="12" cy="18" r="1" fill="currentColor"/></svg>',
  ajustes: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>',
  nuevo: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
  creditos: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20"/></svg>',
};

// ---------- Estado y API ----------
// Purgar cualquier sesión guardada previamente en localStorage (no confiar en el navegador para autologin)
try {
  localStorage.removeItem('panel.token');
  localStorage.removeItem('panel.role');
  localStorage.removeItem('panel.user');
} catch { /* sin acceso a storage */ }

const DEFAULT_IDLE_MS = 10 * 60 * 1000;
const S = {
  token: sessionStorage.getItem('panel.token'),
  role: sessionStorage.getItem('panel.role'),
  user: JSON.parse(sessionStorage.getItem('panel.user') || 'null'),
  idleMs: Number(sessionStorage.getItem('panel.idleMs')) || DEFAULT_IDLE_MS,
  lastActivity: Number(sessionStorage.getItem('panel.lastActivity')) || 0,
  lastPing: Date.now(),
  me: null, settings: null, resellers: null,
};

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(S.token ? { authorization: `Bearer ${S.token}` } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (res.status === 401 && S.token) {
    const msg = data?.message || 'Tu sesión venció o se cerró por inactividad. Ingresá de nuevo.';
    logout(msg, { remote: false });
    throw new Error(msg);
  }
  if (!res.ok) throw new Error(data?.message || `Error ${res.status}`);
  if (S.token) S.lastPing = Date.now();
  return data;
}
const GET = (p) => api('GET', p);
const POST = (p, b = {}) => api('POST', p, b);
const PATCH = (p, b) => api('PATCH', p, b);
const PUT = (p, b) => api('PUT', p, b);
const DEL = (p) => api('DELETE', p);
const isOwner = () => S.role === 'owner';
const custBase = () => (isOwner() ? '/api/owner/customers' : '/api/reseller/customers');

// ---------- UI helpers ----------
let toastTimer;
function toast(msg, kind = '') {
  const t = $('#toast');
  t.textContent = msg; t.className = kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), kind === 'bad' ? 6000 : 3500);
}
function openModal(title, html) {
  $('#modalTitle').textContent = title;
  $('#modalBody').innerHTML = html;
  const m = $('#modal');
  if (!m.open) m.showModal();
  const first = $('#modalBody input:not([type=hidden]):not([type=radio]):not([type=checkbox]), #modalBody textarea');
  if (first && window.matchMedia('(min-width: 821px)').matches) first.focus();
}
function closeModal() { const m = $('#modal'); if (m.open) m.close(); }
function formData(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
    else o[el.name] = el.value.trim();
  }
  return o;
}
const num = (v) => (v === '' || v == null ? undefined : Number(v));
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
  }
  toast('Copiado ✔', 'ok');
}
function seg(name, options, value) {
  return `<div class="seg">${options.map(([v, l]) => `<label><input type="radio" name="${name}" value="${esc(v)}" ${String(v) === String(value) ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
}
function select(name, options, value, attrs = '') {
  return `<select name="${name}" ${attrs}>${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
}
function avatar(name, grad = false) {
  const ch = String(name || 'A').trim()[0]?.toUpperCase() || 'A';
  return `<span class="avatar${grad ? ' grad' : ''}">${esc(ch)}</span>`;
}
function badgeCustomer(c) {
  const s = c.subscription;
  if (s.state === 'disabled') return '<span class="badge">Desactivado</span>';
  if (s.state === 'expired') return '<span class="badge bad">● Vencido</span>';
  if (s.isDemo) return `<span class="badge demo">● Demo · ${s.remainingHours} h</span>`;
  if (new Date(s.expiresAt) - Date.now() < 72 * 3600e3) return '<span class="badge warn">● Vence pronto</span>';
  return '<span class="badge ok">● Activo</span>';
}
const loading = () => '<div class="empty">Cargando…</div>';
function costOf(_screens, months) {
  return Number(months) || 1;
}
function waLink(text, phone) {
  const p = String(phone || '').replace(/\D/g, '');
  return `https://wa.me/${p}?text=${encodeURIComponent(text)}`;
}
function fichaHtml(text, phone, extra = '') {
  return `${extra}<div class="ficha" id="fichaText">${esc(text)}</div>
    <div class="actions"><button class="btn primary" data-act="copyFicha">📋 Copiar ficha</button>
    <a class="btn ok" target="_blank" rel="noopener" href="${esc(waLink(text, phone))}">Enviar por WhatsApp</a></div>`;
}

// ---------- Barra lateral ocultable en PC ----------
function setSidebar(open) {
  const appEl = $('#app');
  if (!appEl) return;
  appEl.classList.toggle('side-open', Boolean(open));
  const btn = $('#menuToggleBtn');
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  const lbl = $('#menuToggleLbl');
  if (lbl) lbl.textContent = open ? 'Ocultar menú' : 'Menú';
}

// ---------- Acciones y formularios (delegación) ----------
const ACT = {};
const FORM = {};
const LIVE = {};
document.addEventListener('click', async (e) => {
  if (e.target.closest('#nav a')) setSidebar(false);
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  e.preventDefault();
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  el.disabled = true;
  try { await fn(el.dataset, el); } catch (err) { toast(err.message, 'bad'); } finally { el.disabled = false; }
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  const fn = FORM[f.dataset.form];
  if (!fn) return;
  const btns = $$('button[type=submit]', f);
  btns.forEach((b) => (b.disabled = true));
  try { await fn(formData(f), f); } catch (err) { toast(err.message, 'bad'); } finally { btns.forEach((b) => (b.disabled = false)); }
});
document.addEventListener('change', (e) => {
  const f = e.target.closest('form[data-live]');
  if (f && LIVE[f.dataset.live]) LIVE[f.dataset.live](f);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#modal')?.open && $('#app')?.classList.contains('side-open')) {
    setSidebar(false);
  }
});

function applyTheme(next) {
  const theme = next || localStorage.getItem('panel.theme') || 'dark';
  if (theme === 'light') document.documentElement.dataset.theme = 'light';
  else document.documentElement.removeAttribute('data-theme');
  localStorage.setItem('panel.theme', theme);
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#ffffff' : '#000000');
  $$('[data-act="toggleTheme"]').forEach((b) => { b.textContent = theme === 'light' ? '🌙 Oscuro' : '☀️ Claro'; });
}
applyTheme();
ACT.toggleTheme = () => applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
ACT.toggleSidebar = () => setSidebar(!$('#app')?.classList.contains('side-open'));
ACT.closeSidebar = () => setSidebar(false);
ACT.closeModal = closeModal;
ACT.copyFicha = () => copyText($('#fichaText').textContent);
ACT.copy = (d) => copyText(d.text);
ACT.logout = () => logout();
ACT.go = (d) => { setSidebar(false); location.hash = d.href; };
ACT.tab = (d) => { const p = parseHash(); p.q[d.key] = d.val; location.hash = buildHash(p.route, p.q); };

// ---------- Login / sesión e inactividad (10 min) + CAPTCHA ----------
function setLoginNotice(msg) {
  const el = $('#loginNotice');
  if (!el) return;
  if (msg) { el.textContent = msg; el.classList.remove('hidden'); }
  else { el.textContent = ''; el.classList.add('hidden'); }
}
function clearLoginInputs() {
  const u = $('#lu'), p = $('#lp'), c = $('#captchaInput');
  if (u) u.value = '';
  if (p) p.value = '';
  if (c) c.value = '';
}
async function loadCaptcha() {
  const img = $('#captchaImg'), idEl = $('#captchaId'), inp = $('#captchaInput');
  if (!img || !idEl) return;
  try {
    const res = await fetch('/api/captcha', { cache: 'no-store' });
    const d = await res.json();
    if (res.ok && d.captchaId && d.image) {
      idEl.value = d.captchaId;
      img.src = d.image;
      if (inp) inp.value = '';
    }
  } catch { /* sin conexión */ }
}
ACT.refreshCaptcha = () => loadCaptcha();
function touchActivity() {
  if (!S.token) return;
  const now = Date.now();
  if (now - S.lastActivity < 1000) return;
  S.lastActivity = now;
  try { sessionStorage.setItem('panel.lastActivity', String(now)); } catch { /* noop */ }
}
let idleTimer = null;
let pingInFlight = false;
function checkIdle() {
  if (!S.token) return false;
  const stored = Number(sessionStorage.getItem('panel.lastActivity') || 0);
  const last = stored || S.lastActivity || 0;
  if (!last || Date.now() - last >= S.idleMs) {
    const mins = Math.max(1, Math.round(S.idleMs / 60000));
    logout(`Tu sesión se cerró automáticamente por ${mins} minutos de inactividad.`, { notify: true });
    return true;
  }
  const pingEvery = Math.min(180000, Math.max(15000, Math.floor(S.idleMs / 2)));
  if (!pingInFlight && last > S.lastPing && Date.now() - S.lastPing >= pingEvery) {
    pingInFlight = true;
    POST('/api/staff/ping').catch(() => {}).finally(() => { pingInFlight = false; });
  }
  return false;
}
function startIdleMonitor() {
  if (idleTimer) clearInterval(idleTimer);
  idleTimer = setInterval(checkIdle, 5000);
}
function stopIdleMonitor() {
  if (idleTimer) { clearInterval(idleTimer); idleTimer = null; }
}
['pointerdown', 'keydown', 'mousemove', 'scroll', 'touchstart', 'click'].forEach((ev) => {
  window.addEventListener(ev, touchActivity, { passive: true });
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkIdle(); });
window.addEventListener('focus', () => checkIdle());

FORM.login = async (d) => {
  try {
    const r = await POST('/api/staff/login', {
      username: d.username,
      password: d.password,
      captchaId: d.captchaId,
      captchaAnswer: d.captchaAnswer,
      website: d.website || '',
    });
    const now = Date.now();
    const idleMs = Math.max(5000, Number(r.idleTimeoutSeconds || 600) * 1000);
    S.token = r.token; S.role = r.role; S.user = r.user; S.idleMs = idleMs; S.lastActivity = now; S.lastPing = now;
    sessionStorage.setItem('panel.token', r.token);
    sessionStorage.setItem('panel.role', r.role);
    sessionStorage.setItem('panel.user', JSON.stringify(r.user));
    sessionStorage.setItem('panel.idleMs', String(idleMs));
    sessionStorage.setItem('panel.lastActivity', String(now));
    setLoginNotice('');
    clearLoginInputs();
    location.hash = '#/inicio';
    await boot();
  } catch (err) {
    await loadCaptcha();
    throw err;
  }
};
function logout(reason = '', { notify = false, remote = true } = {}) {
  const prevToken = S.token;
  stopIdleMonitor();
  stopImportPoll();
  setSidebar(false);
  S.token = S.role = S.user = S.me = S.settings = S.resellers = null;
  S.lastActivity = 0;
  try {
    sessionStorage.removeItem('panel.token');
    sessionStorage.removeItem('panel.role');
    sessionStorage.removeItem('panel.user');
    sessionStorage.removeItem('panel.lastActivity');
    sessionStorage.removeItem('panel.idleMs');
    localStorage.removeItem('panel.token');
    localStorage.removeItem('panel.role');
    localStorage.removeItem('panel.user');
  } catch { /* noop */ }
  if (remote && prevToken) {
    fetch('/api/staff/logout', { method: 'POST', headers: { authorization: `Bearer ${prevToken}` } }).catch(() => {});
  }
  closeModal();
  clearLoginInputs();
  setLoginNotice(reason);
  $('#app').classList.add('hidden'); $('#login').classList.remove('hidden');
  loadCaptcha();
  if (notify && reason) toast(reason, 'bad');
}

// ---------- Rutas y navegación ----------
function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [route, qs] = h.split('?');
  return { route: route || 'inicio', q: Object.fromEntries(new URLSearchParams(qs || '')) };
}
function buildHash(route, q) {
  const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== '' && v != null)).toString();
  return `#/${route}${qs ? '?' + qs : ''}`;
}
const NAV = {
  reseller: [
    ['inicio', 'Inicio', 'Principal'],
    ['clientes', 'Clientes', 'Principal'],
    ['nuevo', 'Nuevo', 'Principal'],
    ['creditos', 'Créditos', 'Saldo'],
    ['movimientos', 'Movimientos', 'Saldo'],
  ],
  owner: [
    ['inicio', 'Inicio', 'Operación'],
    ['revendedores', 'Revendedores', 'Operación'],
    ['clientes', 'Clientes', 'Operación'],
    ['transferencias', 'Transferencias', 'Operación'],
    ['movimientos', 'Movimientos', 'Operación'],
    ['contenido', 'Contenido', 'Catálogo y App'],
    ['packs', 'Packs MP', 'Catálogo y App'],
    ['app', 'App y avisos', 'Catálogo y App'],
    ['ajustes', 'Ajustes', 'Sistema'],
  ],
};
const ROUTE_LABELS = {
  inicio: 'Inicio', revendedores: 'Revendedores', clientes: 'Clientes', nuevo: 'Nuevo cliente',
  transferencias: 'Transferencias', movimientos: 'Movimientos', contenido: 'Contenido',
  packs: 'Packs MP', app: 'App y avisos', ajustes: 'Ajustes', creditos: 'Créditos y Packs',
};
const VIEWS = {};
let pendingBadge = 0;

function syncChromeUser() {
  if (!S.me) return;
  const brand = S.settings?.brand_name || 'AstralTV';
  document.title = `${brand} · Panel`;
  if ($('#brandName')) $('#brandName').textContent = brand;
  if ($('#sideBrandName')) $('#sideBrandName').textContent = brand;
  if ($('#loginBrand')) $('#loginBrand').textContent = brand;
  const who = isOwner() ? `Administrador · ${S.me.username}` : `Revendedor · ${S.me.creditBalance ?? 0} cr.`;
  if ($('#whoami')) $('#whoami').textContent = isOwner() ? 'Administrador' : 'Revendedor';
  if ($('#mWho')) $('#mWho').textContent = who;
  if ($('#topRoleBadge')) $('#topRoleBadge').textContent = isOwner() ? `👑 Admin · ${S.me.username}` : `🧑‍💼 Saldo: ${S.me.creditBalance ?? 0} cr.`;
  if ($('#topSettingsBtn')) $('#topSettingsBtn').classList.toggle('hidden', !isOwner());
  if ($('#sideUserCard')) {
    $('#sideUserCard').innerHTML = `${avatar(S.me.displayName || S.me.username, true)}
      <div class="side-user-meta">
        <div class="side-user-name">${esc(S.me.username)}</div>
        <div class="side-user-sub">${isOwner() ? 'Dueño · Acceso total' : `Saldo: ${S.me.creditBalance ?? 0} créditos`}</div>
      </div>`;
  }
}

function renderNav(active) {
  const items = NAV[S.role] || [];
  const groups = [...new Set(items.map((x) => x[2]))];
  $('#nav').innerHTML = groups.map((g) => `<div class="nav-group">
    <div class="nav-group-title">${esc(g)}</div>
    ${items.filter((x) => x[2] === g).map(([r, l]) =>
      `<a href="#/${r}" class="${r === active ? 'on' : ''}"><span class="i">${NAV_ICONS[r] || ''}</span><span>${esc(l)}</span>${r === 'transferencias' && pendingBadge ? `<span class="badge count">${pendingBadge}</span>` : ''}</a>`).join('')}
  </div>`).join('');
  if ($('#crumbLabel')) $('#crumbLabel').textContent = `/ ${ROUTE_LABELS[active] || active}`;
}

async function render() {
  if (!S.token || checkIdle()) return;
  const { route, q } = parseHash();
  const view = VIEWS[S.role]?.[route] ? route : 'inicio';
  renderNav(view);
  syncChromeUser();
  const el = $('#view');
  el.innerHTML = loading();
  try {
    await VIEWS[S.role][view](el, q);
    syncChromeUser();
  } catch (err) {
    el.innerHTML = `<div class="card"><b>No se pudo cargar.</b><p class="muted">${esc(err.message)}</p><button class="btn" data-act="reload">Reintentar</button></div>`;
  }
}
ACT.reload = () => render();
window.addEventListener('hashchange', () => { setSidebar(false); closeModal(); window.scrollTo(0, 0); render(); });

async function boot() {
  if (!S.token) { logout('', { remote: false }); return; }
  if (checkIdle()) return;
  try {
    if (isOwner()) {
      const [me, settings, resellers, pend] = await Promise.all([
        GET('/api/owner/me'),
        GET('/api/owner/settings'),
        GET('/api/owner/resellers'),
        GET('/api/owner/transfer-reports?status=pending').catch(() => []),
      ]);
      S.me = me;
      S.settings = settings;
      S.resellers = resellers;
      pendingBadge = Array.isArray(pend) ? pend.length : 0;
    } else {
      S.me = await GET('/api/reseller/me');
    }
  } catch (err) {
    if (S.token) toast(err.message, 'bad');
    if (!S.me) { logout('', { remote: false }); return; }
  }
  syncChromeUser();
  setSidebar(false);
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  S.lastActivity = Date.now();
  try { sessionStorage.setItem('panel.lastActivity', String(S.lastActivity)); } catch { /* noop */ }
  startIdleMonitor();
  await render();
}

// =====================================================================
// Clientes (compartido Owner / Revendedor)
// =====================================================================
const FILTERS = [['all', 'Todos'], ['active', 'Activos'], ['demos', 'Demos'], ['expiring72h', 'Por vencer 72 hs'], ['expired', 'Vencidos']];
function resellerName(parentId) {
  if (!isOwner()) return '';
  if (parentId === S.me.id) return 'Directo';
  return S.resellers?.find((r) => r.id === parentId)?.username ?? '-';
}
function customersTable(rows, { showReseller = false } = {}) {
  if (!rows.length) return '<div class="empty">No hay clientes para mostrar.</div>';
  return `<div class="tablewrap"><table class="list resp"><thead><tr><th>Usuario</th>${showReseller ? '<th>Revendedor</th>' : ''}<th>Estado</th><th>Vence</th><th>Pantallas</th><th>Acciones</th></tr></thead><tbody>
    ${rows.map((c) => `<tr class="click" data-act="openCustomer" data-id="${c.id}">
      <td class="main-cell"><span class="cell-user">${avatar(c.username)}<span><b>${esc(c.username)}</b>${c.displayName ? ` <span class="muted small">· ${esc(c.displayName)}</span>` : ''}${c.phone ? `<div class="xs-txt muted">${esc(c.phone)}</div>` : ''}</span></span></td>
      ${showReseller ? `<td data-l="Revendedor">${esc(resellerName(c.parentId))}</td>` : ''}
      <td data-l="Estado">${badgeCustomer(c)}</td>
      <td data-l="Vence">${fmtDate(c.subscription.expiresAt)}</td>
      <td data-l="Pantallas"><span class="badge">${c.subscription.maxScreens} pant.</span></td>
      <td data-l="Acciones"><span class="row-acts">
        <button class="btn xs" type="button" data-act="ficha" data-id="${c.id}" data-phone="${esc(c.phone || '')}" title="Abrir ficha WhatsApp">📋 Ficha</button>
        <button class="btn xs primary" type="button" data-act="openCustomer" data-id="${c.id}">Gestionar</button>
      </span></td></tr>`).join('')}
  </tbody></table></div>`;
}
async function viewCustomers(el, q) {
  const filter = q.f || 'all';
  const params = new URLSearchParams({ filter, ...(q.s ? { search: q.s } : {}), ...(isOwner() && q.r ? { resellerId: q.r } : {}) });
  el.innerHTML = `<div class="top">
      <div class="top-titles"><h2>Clientes</h2><p class="top-sub">${isOwner() ? 'Todos los clientes de tu red (directos y revendedores)' : 'Tus clientes activos, demos y vencimientos'}</p></div>
      <button class="btn primary shrink" data-act="go" data-href="#/nuevo">➕ Nuevo cliente</button>
    </div>
    <div class="card" style="padding:12px 14px">
      <div class="tabs">${FILTERS.map(([k, l]) => `<button class="${k === filter ? 'on' : ''}" data-act="tab" data-key="f" data-val="${k}">${l}</button>`).join('')}</div>
      <form class="row" data-form="searchCustomers">
        <input name="s" placeholder="Buscar por usuario, nombre o WhatsApp…" value="${esc(q.s || '')}">
        ${isOwner() ? select('r', [['', 'Todos los revendedores'], [S.me.id, 'Directos (míos)'], ...(S.resellers || []).map((r) => [r.id, r.username])], q.r || '') : ''}
        <button class="btn shrink" type="submit">🔍 Buscar</button>
      </form>
    </div>
    <div class="card" id="custList">${loading()}</div>`;
  const rows = await GET(`${custBase()}?${params}`);
  $('#custList').innerHTML = customersTable(rows, { showReseller: isOwner() });
}
FORM.searchCustomers = (d) => { const p = parseHash(); location.hash = buildHash('clientes', { ...p.q, s: d.s, r: d.r }); };

async function openCustomer(id) {
  const c = await GET(`${custBase()}/${id}`);
  const s = c.subscription;
  const screens = c.screens || [];
  const months = [1, 2, 3, 6, 12].map((m) => [m, plural(m, 'mes', 'meses')]);
  const renewLabel = s.isDemo ? 'Activar mes completo' : 'Renovar';
  openModal(c.username, `
    <div style="margin-top:12px">${badgeCustomer(c)}</div>
    <div class="kv">
      <div>Nombre</div><div>${esc(c.displayName || '-')}</div>
      <div>Teléfono</div><div>${esc(c.phone || '-')}</div>
      ${isOwner() ? `<div>Revendedor</div><div>${esc(resellerName(c.parentId))}</div>` : ''}
      <div>Tipo</div><div>${s.isDemo ? `Demo de ${s.demoHours} h` : 'Mensual'}</div>
      <div>Vence</div><div>${fmtDate(s.expiresAt)}</div>
      <div>Pantallas</div><div>${screens.length} en uso de ${s.maxScreens}</div>
      ${c.notes ? `<div>Notas</div><div>${esc(c.notes)}</div>` : ''}
    </div>
    ${screens.length ? `<div class="small"><b>Mirando ahora:</b> ${screens.map((x) => `▶️ ${esc(x.name || 'Equipo')}`).join(' · ')}</div>` : ''}
    <div class="card" style="margin:12px 0 0"><h3>📺 Equipos vinculados (${(c.devices || []).length})</h3>
      ${(c.devices || []).length ? (c.devices || []).map((d) => `<div class="row" style="padding:6px 0;border-bottom:1px solid var(--line-soft)"><div>${esc(d.name || 'Equipo')} <span class="muted small">${esc(d.platform || '')} · visto ${fmtDate(d.lastSeenAt || d.linkedAt)}</span></div>
        <button class="btn sm danger shrink" data-act="revokeDevice" data-cid="${c.id}" data-id="${d.id}" data-name="${esc(d.name || 'este equipo')}">Desvincular</button></div>`).join('') : '<div class="muted small">Ninguno todavía. Usá "Vincular TV" o que el cliente ingrese con usuario y clave.</div>'}
    </div>

    <form class="card" style="margin-top:14px" data-form="setScreens">
      <h3>🖥️ Pantallas simultáneas</h3>
      <input type="hidden" name="id" value="${c.id}">
      ${seg('maxScreens', [[1, '1 pantalla'], [2, '2 pantallas'], [3, '3 pantallas']], s.maxScreens)}
      <div class="hint">Cambiar pantallas no renueva ni descuenta créditos (máx. 3).</div>
      <button class="btn block" type="submit" style="margin-top:10px">Guardar pantallas</button>
    </form>

    <form class="card" style="margin-top:14px" data-form="renew" data-live="renewCost">
      <h3>${s.isDemo ? '📅 Activar mes completo' : '📅 Sumar meses (renovar)'}</h3>
      <input type="hidden" name="id" value="${c.id}"><input type="hidden" name="demo" value="${s.isDemo ? 1 : 0}">
      <label>${s.isDemo ? 'Duración' : 'Meses a sumar'}</label>${seg('months', s.isDemo ? [[1, '1 mes']] : months, 1)}
      <div class="cost" id="renewCost"></div>
      <button class="btn primary block" type="submit" id="renewBtn">${renewLabel}</button>
    </form>

    ${isOwner() ? `<form class="card" style="margin-top:14px" data-form="setExpiry">
      <h3>🗓️ Ajustar fecha de vencimiento</h3>
      <input type="hidden" name="id" value="${c.id}">
      <label>Vencimiento (hora de Argentina)</label>
      <input type="datetime-local" name="expiresAt" value="${esc(toARInput(s.expiresAt))}" required>
      <div class="hint">Solo administrador: te permite fijar manualmente cualquier fecha y hora exacta.</div>
      <button class="btn block" type="submit" style="margin-top:10px">Guardar fecha</button>
    </form>` : ''}

    <div class="actions">
      <button class="btn" data-act="ficha" data-id="${c.id}" data-phone="${esc(c.phone || '')}">📋 Ficha WhatsApp</button>
      <button class="btn" data-act="pairForm" data-id="${c.id}" data-name="${esc(c.username)}">📺 Vincular TV</button>
      <button class="btn" data-act="releaseScreens" data-id="${c.id}">🔓 Liberar pantallas</button>
      <button class="btn" data-act="resetPass" data-id="${c.id}" data-phone="${esc(c.phone || '')}">🔑 Nueva clave</button>
      <button class="btn" data-act="editCustomer" data-id="${c.id}">✏️ Editar</button>
      ${s.state === 'disabled'
        ? `<button class="btn ok" data-act="setCustStatus" data-id="${c.id}" data-status="active">Reactivar</button>`
        : `<button class="btn danger" data-act="setCustStatus" data-id="${c.id}" data-status="disabled">Desactivar</button>`}
    </div>`);
  window.__cust = c;
  LIVE.renewCost($('#modalBody form[data-form=renew]'));
}
ACT.openCustomer = (d) => openCustomer(d.id);
LIVE.renewCost = (f) => {
  const d = formData(f);
  const box = $('#renewCost');
  if (!box) return;
  const c = window.__cust;
  const months = Number(d.months);
  const daysPerCredit = S.me?.daysPerCredit || S.settings?.days_per_credit || 30;
  const days = months * daysPerCredit;
  const expMs = new Date(c.subscription.expiresAt).getTime();
  const addsToCurrent = !c.subscription.isDemo && expMs > Date.now();
  const base = addsToCurrent ? expMs : Date.now();
  const newExp = new Date(base + days * 86400e3);
  const btn = $('#renewBtn');
  if (btn) btn.textContent = c.subscription.isDemo ? 'Activar mes completo' : `Sumar ${plural(months, 'mes', 'meses')}`;
  const expLine = `<span class="muted">Nuevo vencimiento: <b>${fmtDate(newExp)}</b>${addsToCurrent ? ` (+${days} días sumados al vencimiento actual)` : ' (arranca desde hoy)'}</span>`;
  if (isOwner()) {
    box.innerHTML = `Sin costo: como administrador no descuenta créditos.<br>${expLine}`;
    return;
  }
  const cost = costOf(c.subscription.maxScreens, months);
  const after = S.me.creditBalance - cost;
  box.innerHTML = `Cuesta <b>${plural(cost, 'crédito', 'créditos')}</b> · te quedan <b class="${after < 0 ? 'neg' : ''}">${after}</b><br>${expLine}`;
};
FORM.setScreens = async (d) => {
  const maxScreens = Number(d.maxScreens);
  await PATCH(`${custBase()}/${d.id}`, { maxScreens });
  toast(`Pantallas actualizadas a ${maxScreens} ✔`, 'ok');
  openCustomer(d.id); render();
};
FORM.setExpiry = async (d) => {
  const iso = fromARInput(d.expiresAt);
  if (!iso) throw new Error('Elegí una fecha y hora válida');
  await PATCH(`/api/owner/customers/${d.id}`, { expiresAt: iso });
  toast('Fecha de vencimiento actualizada ✔', 'ok');
  openCustomer(d.id); render();
};
FORM.renew = async (d) => {
  const c = window.__cust;
  const months = Number(d.months);
  const label = d.demo === '1' ? 'activar el mes completo' : `sumar ${plural(months, 'mes', 'meses')}`;
  if (!isOwner() && !confirm(`¿Confirmás ${label}? Se descuentan ${plural(costOf(c.subscription.maxScreens, months), 'crédito', 'créditos')}.`)) return;
  const r = await POST(`${custBase()}/${d.id}/renew`, { months });
  if (r.creditBalance != null && S.me) { S.me.creditBalance = r.creditBalance; syncChromeUser(); }
  toast(r.converted ? 'Demo convertida a mes completo ✔' : 'Renovado ✔', 'ok');
  openModal('Listo: ' + r.customer.username, fichaHtml(r.whatsapp, window.__cust?.phone,
    `<p>Vence el <b>${fmtDate(r.customer.subscription.expiresAt)}</b>.${r.creditBalance != null ? ` Saldo: <b>${r.creditBalance}</b> créditos.` : ''}</p>`));
  render();
};
ACT.ficha = async (d) => {
  const r = await GET(`${custBase()}/${d.id}/whatsapp`);
  openModal('Ficha para WhatsApp', fichaHtml(r.whatsapp, d.phone, '<p class="small muted">La clave no se muestra porque no se guarda a la vista. Si el cliente no la tiene, generá una nueva.</p>'));
};
ACT.revokeDevice = async (d) => {
  if (!confirm(`¿Desvincular ${d.name}? Va a tener que volver a ingresar o vincularse con un código.`)) return;
  await POST(`${custBase()}/${d.cid}/devices/${d.id}/revoke`);
  toast('Equipo desvinculado ✔', 'ok'); openCustomer(d.cid);
};
ACT.releaseScreens = async (d) => {
  await POST(`${custBase()}/${d.id}/release-screens`);
  toast('Pantallas liberadas ✔. El cliente ya puede entrar desde otro equipo', 'ok');
  openCustomer(d.id);
};
ACT.resetPass = async (d) => {
  if (!confirm('¿Generar una clave nueva? La anterior deja de funcionar en los equipos nuevos.')) return;
  const r = await POST(`${custBase()}/${d.id}/reset-password`);
  openModal('Clave nueva', fichaHtml(r.whatsapp, d.phone, `<p>Clave nueva: <b>${esc(r.password)}</b></p>`));
};
ACT.setCustStatus = async (d) => {
  if (d.status === 'disabled' && !confirm('¿Desactivar este cliente? Se corta lo que esté mirando.')) return;
  await PATCH(`${custBase()}/${d.id}`, { status: d.status });
  toast(d.status === 'disabled' ? 'Cliente desactivado' : 'Cliente reactivado', 'ok');
  openCustomer(d.id); render();
};
ACT.editCustomer = () => {
  const c = window.__cust;
  openModal('Editar ' + c.username, `<form data-form="editCustomer">
    <input type="hidden" name="id" value="${c.id}">
    <label>Nombre</label><input name="displayName" value="${esc(c.displayName || '')}">
    <label>Teléfono (WhatsApp, con código de país)</label><input name="phone" inputmode="tel" placeholder="5493511234567" value="${esc(c.phone || '')}">
    <label>Notas</label><textarea name="notes">${esc(c.notes || '')}</textarea>
    <button class="btn primary block" type="submit">Guardar</button></form>`);
};
FORM.editCustomer = async (d) => {
  await PATCH(`${custBase()}/${d.id}`, { displayName: d.displayName || null, phone: d.phone || null, notes: d.notes || null });
  toast('Guardado ✔', 'ok'); openCustomer(d.id); render();
};
ACT.pairForm = (d) => {
  openModal('Vincular TV a ' + d.name, `<form data-form="pair">
    <p class="muted small">En la TV abrí la app y te va a mostrar un código de 6 números. Pedíselo al cliente ("pasame los 6 números que te aparecen en la tele").</p>
    <input type="hidden" name="customerId" value="${d.id}">
    <input class="code6" name="code" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="000000" required>
    <button class="btn primary block" type="submit">Vincular</button></form>`);
};
FORM.pair = async (d) => {
  const code = d.code.replace(/\D/g, '');
  if (code.length !== 6) throw new Error('El código tiene 6 números');
  const r = await POST(isOwner() ? '/api/owner/pair' : '/api/reseller/pair', { code, customerId: d.customerId });
  toast(`TV vinculada ✔ ${r.deviceName ? '(' + r.deviceName + ')' : ''}. En unos segundos arranca sola`, 'ok');
  openCustomer(d.customerId);
};

// ---------- Alta de cliente (2 columnas en PC con resumen en vivo) ----------
async function viewNew(el) {
  if (!isOwner()) S.me = await GET('/api/reseller/me');
  const hours = (S.me.demos?.hoursAllowed || S.settings?.demo_hours_allowed || [1, 2]);
  const demosInfo = !isOwner() ? `<span class="muted small">Demos hoy: <b>${S.me.demos.today} de ${S.me.demos.dailyLimit}</b></span>` : '';
  el.innerHTML = `<div class="top">
      <div class="top-titles"><h2>${isOwner() ? 'Nuevo cliente directo' : 'Nuevo cliente o demo'}</h2>
      <p class="top-sub">Al crear se genera automáticamente la ficha lista para enviar por WhatsApp en 1 toque.</p></div>
    </div>
    <div class="split-7-5">
      <form class="card" data-form="newCustomer" data-live="newCost">
        <label>Tipo de cuenta</label>${seg('kind', [['demo', '🎬 Demo gratis'], ['monthly', '⭐ Mensual']], 'demo')}
        <div data-show="demo"><label>Duración de la demo</label>${seg('demoHours', hours.map((h) => [h, `${h} hora${h > 1 ? 's' : ''}`]), hours[0])}<div style="margin-top:6px">${demosInfo}</div></div>
        <div data-show="monthly" class="hidden">
          <label>Duración</label>${select('months', [1, 2, 3, 6, 12].map((m) => [m, plural(m, 'mes', 'meses')]), 1)}
          ${isOwner() ? '<label>…o una cantidad de días libre (opcional)</label><input name="days" type="number" min="1" max="3660" placeholder="Ej: 15">' : ''}
        </div>
        <label>Pantallas simultáneas (sin recargo)</label>${seg('maxScreens', [[1, '1 pantalla'], [2, '2 pantallas'], [3, '3 pantallas']], 1)}
        <label>Usuario</label><input name="username" autocapitalize="none" autocomplete="off" required minlength="3" maxlength="32" placeholder="ej: juanperez">
        <label>Clave (dejala vacía y se genera sola · mínimo 6)</label><input name="password" autocomplete="new-password" minlength="6" maxlength="64">
        <div class="row"><div><label>Nombre (opcional)</label><input name="displayName"></div>
          <div><label>WhatsApp (opcional)</label><input name="phone" inputmode="tel" placeholder="5493511234567"></div></div>
        <button class="btn primary block" type="submit">Crear cuenta y abrir ficha WhatsApp</button>
      </form>
      <div class="card accent live-summary">
        <div class="top" style="margin-bottom:10px">
          <h3 style="margin:0">Resumen en vivo</h3>
          <span id="newCostBadge" class="badge ok">Gratis</span>
        </div>
        <div id="newCost" class="summary-list"></div>
      </div>
    </div>`;
  const f = $('form[data-form=newCustomer]', el);
  f.addEventListener('input', () => LIVE.newCost(f));
  LIVE.newCost(f);
}
LIVE.newCost = (f) => {
  const d = formData(f);
  $$('[data-show]', f).forEach((x) => x.classList.toggle('hidden', x.dataset.show !== d.kind));
  const box = $('#newCost');
  const bdg = $('#newCostBadge');
  if (!box) return;
  const scr = plural(Number(d.maxScreens) || 1, 'pantalla simultánea', 'pantallas simultáneas');
  if (d.kind === 'demo') {
    if (bdg) { bdg.className = 'badge ok'; bdg.textContent = 'Gratis'; }
    box.innerHTML = `<div class="summary-row"><span class="muted">Plan</span><b>Demo ${esc(d.demoHours)} h</b></div>
      <div class="summary-row"><span class="muted">Pantallas</span><b>${scr}</b></div>
      <div class="summary-row sep"><span class="muted">Costo</span><b class="ok-txt">0 créditos</b></div>
      <div class="hint" style="margin-top:4px">Después la podés pasar a mes completo con el mismo usuario.</div>`;
    return;
  }
  const planLbl = isOwner() && d.days ? `${d.days} días (personalizado)` : `Mensual (${plural(Number(d.months) || 1, 'mes', 'meses')})`;
  if (isOwner()) {
    if (bdg) { bdg.className = 'badge ok'; bdg.textContent = 'Sin costo'; }
    box.innerHTML = `<div class="summary-row"><span class="muted">Plan</span><b>${esc(planLbl)}</b></div>
      <div class="summary-row"><span class="muted">Pantallas</span><b>${scr}</b></div>
      <div class="summary-row sep"><span class="muted">Costo</span><b class="ok-txt">Cliente directo (0 cr.)</b></div>`;
    return;
  }
  const cost = costOf(d.maxScreens, Number(d.months));
  const after = S.me.creditBalance - cost;
  if (bdg) { bdg.className = after < 0 ? 'badge bad' : 'badge info'; bdg.textContent = plural(cost, 'crédito', 'créditos'); }
  box.innerHTML = `<div class="summary-row"><span class="muted">Plan</span><b>${esc(planLbl)}</b></div>
    <div class="summary-row"><span class="muted">Pantallas</span><b>${scr}</b></div>
    <div class="summary-row"><span class="muted">Saldo actual</span><b>${S.me.creditBalance} créditos</b></div>
    <div class="summary-row sep"><span class="muted">Te quedan</span><b class="${after < 0 ? 'neg' : 'ok-txt'}">${after} créditos</b></div>`;
};
FORM.newCustomer = async (d, f) => {
  const body = { kind: d.kind, username: d.username.toLowerCase(), maxScreens: Number(d.maxScreens), displayName: d.displayName || undefined, phone: d.phone || undefined, password: d.password || undefined };
  if (d.kind === 'demo') body.demoHours = Number(d.demoHours);
  else if (isOwner() && d.days) body.days = Number(d.days);
  else body.months = Number(d.months);
  const r = await POST(isOwner() ? '/api/owner/customers' : '/api/reseller/customers', body);
  if (r.creditBalance != null && S.me) { S.me.creditBalance = r.creditBalance; syncChromeUser(); }
  f.reset(); LIVE.newCost(f);
  window.__cust = r.customer;
  openModal('Cliente creado ✔', fichaHtml(r.whatsapp, d.phone,
    `<p>Usuario <b>${esc(r.customer.username)}</b> · clave <b>${esc(r.password)}</b><br><span class="muted small">Vence ${fmtDate(r.customer.subscription.expiresAt)}${r.creditBalance != null ? ` · saldo ${r.creditBalance} créditos` : ''}</span></p>`)
    + `<div class="actions"><button class="btn" data-act="pairForm" data-id="${r.customer.id}" data-name="${esc(r.customer.username)}">📺 Vincular TV ahora</button></div>`);
};

// =====================================================================
// Revendedor
// =====================================================================
async function resellerHome(el) {
  S.me = await GET('/api/reseller/me');
  const m = S.me;
  const exp = await GET('/api/reseller/customers?filter=expiring72h&limit=20');
  const demoPct = m.demos.dailyLimit > 0 ? Math.min(100, Math.round((m.demos.today / m.demos.dailyLimit) * 100)) : 0;
  el.innerHTML = `
    ${m.status !== 'active' ? `<div class="card warn"><b>Tu cuenta está ${m.status === 'paused' ? 'pausada' : 'bloqueada'}.</b> Podés ver tus clientes pero no crear ni renovar. Hablá con el administrador.</div>` : ''}
    <div class="vip-wallet">
      <div class="vip-top">
        <div>
          <div class="vip-kicker">Hola, ${esc(m.displayName || m.username)} · Panel Revendedor</div>
          <div class="vip-bal stat big"><div class="n ${m.creditBalance < 0 ? 'neg' : ''}">${m.creditBalance}</div><span>créditos disponibles</span></div>
          <div class="vip-sub">1 crédito = ${m.daysPerCredit} días · hasta 3 pantallas simultáneas incluidas sin recargo</div>
        </div>
        <button class="btn vip-cta shrink" data-act="go" data-href="#/creditos">💳 Cargar saldo</button>
      </div>
      <div class="wallet-box">
        <div class="wallet-row">
          <span>Demos usadas hoy</span>
          <b>${m.demos.today} / ${m.demos.dailyLimit} <span style="opacity:.78;font-weight:400">(se renuevan 00:00)</span></b>
        </div>
        <div class="wallet-bar"><div class="wallet-bar-fill" style="width:${demoPct}%"></div></div>
      </div>
    </div>

    <div class="quick-tiles">
      <button type="button" class="quick-tile hi" data-act="go" data-href="#/nuevo">
        <span class="qt-ico">🎬</span>
        <span class="qt-title">Nueva demo / cliente</span>
        <span class="qt-sub">Crea y envía la ficha WhatsApp</span>
      </button>
      <button type="button" class="quick-tile" data-act="pairPick">
        <span class="qt-ico">📺</span>
        <span class="qt-title">Vincular una TV</span>
        <span class="qt-sub">Activar con código de 6 dígitos</span>
      </button>
    </div>

    <div class="card">
      <div class="top" style="margin-bottom:10px">
        <h3 style="margin:0">⏰ Por vencer en 72 hs</h3>
        ${m.expiringIn72h ? `<span class="badge warn">${m.expiringIn72h} por vencer</span>` : ''}
      </div>
      ${exp.length ? customersTable(exp) : '<div class="empty">Ninguno por ahora 👌</div>'}
    </div>`;
}
ACT.pairPick = async () => {
  const rows = await GET(`${custBase()}?filter=active&limit=500`);
  if (!rows.length) { toast('Primero creá un cliente (puede ser una demo)', 'bad'); return; }
  openModal('Vincular una TV', `<form data-form="pair">
    <label>Cliente</label>${select('customerId', rows.map((c) => [c.id, `${c.username}${c.displayName ? ' · ' + c.displayName : ''}${c.subscription.isDemo ? ' (demo)' : ''}`]), rows[0].id)}
    <label>Código de 6 números que muestra la TV</label>
    <input class="code6" name="code" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="000000" required>
    <button class="btn primary block" type="submit">Vincular</button></form>`);
};

async function resellerCredits(el) {
  const [packs, reports] = await Promise.all([GET('/api/reseller/packs'), GET('/api/reseller/transfer-reports')]);
  S.me = await GET('/api/reseller/me');
  const st = { pending: ['Pendiente', 'warn'], approved: ['Aprobado', 'ok'], rejected: ['Rechazado', 'bad'] };
  const midIdx = packs.length >= 3 ? 1 : -1;
  el.innerHTML = `<div class="top">
      <div class="top-titles"><h2>Cargar créditos</h2><p class="top-sub">Acreditación automática con Mercado Pago o aviso de transferencia al administrador</p></div>
      <span class="badge info shrink" style="font-size:13.5px">Saldo: ${S.me.creditBalance} cr.</span>
    </div>
    <div class="card"><h3>💳 Comprar con Mercado Pago</h3>
      ${packs.length ? `<div class="pack-grid">${packs.map((p, idx) => {
        const hi = idx === midIdx;
        return `<div class="pack-card ${hi ? 'featured' : ''}">
          <div>
            <div class="pack-top"><span class="pack-tier">${hi ? '★ ' : ''}${esc(p.tier || (hi ? 'Más elegido' : 'Pack'))}</span><span class="badge">${money(p.price_ars / p.credits)} / cr.</span></div>
            <div class="pack-name">${esc(p.name)}</div>
            <div class="pack-cr">${p.credits} <span>créditos</span></div>
            <div class="pack-price">${money(p.price_ars)}</div>
          </div>
          <button class="btn ${hi ? 'primary' : ''} block" style="margin-top:6px" data-act="buyPack" data-id="${p.id}">Comprar con Mercado Pago</button>
        </div>`;
      }).join('')}</div>
      <p class="small muted" style="margin:0">Se acreditan solos apenas Mercado Pago aprueba el pago.</p>` : '<div class="empty">Todavía no hay packs a la venta.</div>'}
    </div>
    <form class="card" data-form="transferReport">
      <h3>💸 Avisar una transferencia / pago</h3>
      <p class="small muted" style="margin:0 0 8px">Si le pagaste al administrador por otro medio, avisale acá y cuando lo confirme se te cargan los créditos.</p>
      <label>Medio</label>${seg('method', Object.entries(METHODS), 'transfer')}
      <div class="row"><div><label>Créditos que pedís</label><input name="creditsRequested" type="number" min="1" required></div>
        <div><label>Monto pagado ($)</label><input name="amountArs" type="number" min="0" step="0.01"></div></div>
      <label>Comprobante / referencia</label><input name="reference" placeholder="Ej: Op. 123456 BBVA">
      <button class="btn primary block" type="submit">Enviar aviso</button>
    </form>
    <div class="card"><h3>Mis avisos</h3>${reports.length ? `<div class="tablewrap"><table class="list resp"><thead><tr><th>Fecha</th><th>Medio</th><th>Créditos</th><th>Monto</th><th>Estado</th></tr></thead><tbody>
      ${reports.map((r) => `<tr><td class="main-cell">${fmtDate(r.created_at)}</td><td data-l="Medio">${METHODS[r.method]}${r.reference ? ` <span class="muted small">${esc(r.reference)}</span>` : ''}</td>
        <td data-l="Créditos">${r.status === 'approved' ? r.credits_granted : r.credits_requested}</td><td data-l="Monto">${money(r.amount_ars)}</td>
        <td data-l="Estado"><span class="badge ${st[r.status][1]}">${st[r.status][0]}</span>${r.resolution_note ? ` <span class="muted small">${esc(r.resolution_note)}</span>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">Sin avisos.</div>'}</div>`;
}
ACT.buyPack = async (d) => {
  const r = await POST(`/api/reseller/packs/${d.id}/checkout`);
  window.location.href = r.checkoutUrl;
};
FORM.transferReport = async (d, f) => {
  await POST('/api/reseller/transfer-reports', { method: d.method, creditsRequested: Number(d.creditsRequested), amountArs: num(d.amountArs) ?? null, reference: d.reference || null });
  f.reset(); toast('Aviso enviado ✔. Te avisamos cuando se acredite', 'ok'); render();
};

function ledgerTable(rows, { owner = false } = {}) {
  if (!rows.length) return '<div class="empty">Sin movimientos.</div>';
  return `<div class="tablewrap"><table class="list resp"><thead><tr><th>Fecha</th>${owner ? '<th>Revendedor</th>' : ''}<th>Movimiento</th><th>Cliente</th><th>Créditos</th><th>Saldo</th>${owner ? '<th>Nota</th>' : ''}</tr></thead><tbody>
    ${rows.map((l) => `<tr><td class="main-cell">${fmtDate(l.created_at)}</td>${owner ? `<td data-l="Revendedor">${esc(l.reseller)}</td>` : ''}
      <td data-l="Movimiento">${esc(SOURCES[l.source] || l.source)}</td><td data-l="Cliente">${esc(l.customer || '-')}</td>
      <td data-l="Créditos"><b class="${l.amount < 0 ? 'neg' : 'ok-txt'}">${l.amount > 0 ? '+' : ''}${l.amount}</b></td>
      <td data-l="Saldo">${l.balance_after}</td>${owner ? `<td data-l="Nota" class="small muted">${esc(l.reference_note || '')}${l.actor ? ` · ${esc(l.actor)}` : ''}</td>` : ''}</tr>`).join('')}
  </tbody></table></div>`;
}
async function resellerLedger(el) {
  const rows = await GET('/api/reseller/ledger?limit=300');
  const tot = (pred) => rows.filter(pred).reduce((a, l) => a + l.amount, 0);
  el.innerHTML = `<div class="top"><h2>Movimientos de créditos</h2></div>
    <div class="grid"><div class="card stat"><div class="n ok-txt">+${tot((l) => l.amount > 0)}</div><div class="l">créditos cargados</div></div>
      <div class="card stat"><div class="n neg">${tot((l) => l.amount < 0)}</div><div class="l">créditos usados</div></div></div>
    <div class="card">${ledgerTable(rows)}</div>`;
}

VIEWS.reseller = { inicio: resellerHome, clientes: viewCustomers, nuevo: viewNew, creditos: resellerCredits, movimientos: resellerLedger };

// =====================================================================
// Owner
// =====================================================================
async function refreshResellers() { S.resellers = await GET('/api/owner/resellers'); return S.resellers; }

async function ownerHome(el) {
  const d = await GET('/api/owner/dashboard');
  pendingBadge = d.pendingTransferReports.length; renderNav('inicio');
  const st = d.stats || {};
  const moved = (src) => d.ledgerLast24h.filter((m) => src.includes(m.source)).reduce((a, m) => a + Math.abs(Number(m.credits)), 0);
  el.innerHTML = `<div class="top">
      <div class="top-titles"><h2>Panel de control</h2><p class="top-sub">Resumen general en vivo · ${fmtDate(d.generatedAt)}</p></div>
      <div class="row-acts shrink">
        <button class="btn primary sm" data-act="go" data-href="#/nuevo">➕ Nuevo cliente</button>
        <button class="btn sm" data-act="go" data-href="#/ajustes">⚙️ Ajustes</button>
      </div>
    </div>
    <div class="grid-5">
      <div class="card stat accent"><div class="n accent-txt">${st.active_monthly ?? 0}</div><div class="l">clientes mensuales activos</div></div>
      <div class="card stat"><div class="n">${st.active_demos ?? 0}</div><div class="l">demos activas</div></div>
      <div class="card stat ${d.expiring72h.length ? 'warn' : ''}"><div class="n ${d.expiring72h.length ? 'warn-txt' : ''}">${d.expiring72h.length}</div><div class="l">vencen en 72 hs</div></div>
      <div class="card stat"><div class="n ok-txt">+${moved(['mercadopago', 'manual_transfer', 'manual_cash', 'manual_usdt'])}</div><div class="l">créditos vendidos (24 hs)</div></div>
      <div class="card stat"><div class="n">${moved(['spend_new', 'spend_renew', 'spend_convert'])}</div><div class="l">créditos usados (24 hs)</div></div>
    </div>
    ${d.pendingTransferReports.length ? `<div class="card warn">
      <div class="top" style="margin-bottom:8px">
        <h3 style="margin:0">💸 Transferencias para aprobar <span class="badge warn">${d.pendingTransferReports.length}</span></h3>
        <button class="btn xs" data-act="go" data-href="#/transferencias">Ver todas ›</button>
      </div>
      ${transferRows(d.pendingTransferReports, true)}
    </div>` : ''}
    <div class="split-8-4">
      <div class="card">
        <div class="top" style="margin-bottom:8px"><h3 style="margin:0">⏰ Por vencer en 72 hs</h3><button class="btn xs" data-act="go" data-href="#/clientes?f=expiring72h">Ir a Clientes ›</button></div>
        ${d.expiring72h.length ? `<div class="tablewrap"><table class="list resp"><thead><tr><th>Cliente</th><th>Revendedor</th><th>Vence</th><th>Pantallas</th></tr></thead><tbody>
          ${d.expiring72h.map((c) => `<tr><td class="main-cell"><span class="cell-user">${avatar(c.username)}<span><b>${esc(c.username)}</b>${c.display_name ? ` <span class="muted small">${esc(c.display_name)}</span>` : ''}</span></span></td><td data-l="Revendedor">${esc(c.reseller)}</td><td data-l="Vence"><span class="badge warn">${fmtDate(c.expires_at)}</span></td><td data-l="Pantallas">${c.max_screens}</td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty">Ninguno 👌</div>'}
      </div>
      <div>
        <div class="card"><h3>🔋 Revendedores con poco saldo</h3>
          ${d.lowBalanceResellers.length ? d.lowBalanceResellers.map((r) => `<div class="summary-row" style="padding:7px 0;border-bottom:1px solid var(--line-soft)"><b>${esc(r.username)}</b><span class="badge ${r.credit_balance <= 0 ? 'bad' : 'warn'}">${r.credit_balance} cr.</span></div>`).join('') : '<div class="empty">Todos con buen saldo 👌</div>'}
        </div>
        ${d.demosToday.length ? `<div class="card"><h3>🎬 Demos de hoy</h3><div class="chips">${d.demosToday.map((x) => `<span class="badge info">${esc(x.reseller)}: ${x.demos}</span>`).join('')}</div></div>` : ''}
      </div>
    </div>`;
}

// ---------- Revendedores ----------
async function ownerResellers(el) {
  const rows = await refreshResellers();
  const totalBal = rows.reduce((a, r) => a + Number(r.credit_balance || 0), 0);
  const totalAct = rows.reduce((a, r) => a + Number(r.active_customers || 0), 0);
  el.innerHTML = `<div class="top">
      <div class="top-titles"><h2>Revendedores</h2><p class="top-sub">${plural(rows.length, 'cuenta', 'cuentas')} · ${nf(totalBal)} créditos en circulación · ${nf(totalAct)} clientes activos</p></div>
      <button class="btn primary shrink" data-act="newReseller">➕ Nuevo revendedor</button>
    </div>
    <div class="card">${rows.length ? `<div class="tablewrap"><table class="list resp"><thead><tr><th>Usuario</th><th>Estado</th><th>Saldo</th><th>Clientes activos</th><th>Demos/día</th></tr></thead><tbody>
      ${rows.map((r) => `<tr class="click" data-act="openReseller" data-id="${r.id}"><td class="main-cell"><span class="cell-user">${avatar(r.username, true)}<span><b>${esc(r.username)}</b>${r.display_name ? ` <span class="muted small">· ${esc(r.display_name)}</span>` : ''}</span></span></td>
        <td data-l="Estado"><span class="badge ${RSTATUS[r.status][1]}">● ${RSTATUS[r.status][0]}</span></td>
        <td data-l="Saldo"><b class="${r.credit_balance < 0 ? 'neg' : ''}">${r.credit_balance} cr.</b></td>
        <td data-l="Clientes activos">${r.active_customers} <span class="muted small">de ${r.total_customers}</span></td>
        <td data-l="Demos/día">${r.daily_demo_limit ?? `${S.settings.default_daily_demo_limit} (general)`}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty">Todavía no hay revendedores.</div>'}</div>`;
}
ACT.newReseller = () => openModal('Nuevo revendedor', `<form data-form="newReseller">
  <label>Usuario</label><input name="username" autocapitalize="none" autocomplete="off" required minlength="3" maxlength="32">
  <label>Clave (mínimo 8)</label><input name="password" autocomplete="new-password" required minlength="8">
  <div class="row"><div><label>Nombre</label><input name="displayName"></div><div><label>WhatsApp</label><input name="phone" inputmode="tel"></div></div>
  <div class="row"><div><label>Créditos iniciales</label><input name="initialCredits" type="number" min="0" value="0"></div>
    <div><label>Demos por día</label><input name="dailyDemoLimit" type="number" min="0" placeholder="General (${S.settings.default_daily_demo_limit})"></div></div>
  <button class="btn primary block" type="submit">Crear revendedor</button></form>`);
FORM.newReseller = async (d) => {
  const r = await POST('/api/owner/resellers', { username: d.username.toLowerCase(), password: d.password, displayName: d.displayName || undefined, phone: d.phone || undefined,
    initialCredits: Number(d.initialCredits) || undefined, initialSource: 'manual_adjust', dailyDemoLimit: num(d.dailyDemoLimit) });
  await refreshResellers();
  const link = `${location.origin}/panel/`;
  const msg = `Hola! Ya tenés tu acceso al panel de revendedor:\n${link}\nUsuario: ${r.username}\nClave: ${d.password}\nSaldo inicial: ${r.creditBalance} créditos`;
  openModal('Revendedor creado ✔', fichaHtml(msg, d.phone));
  render();
};
ACT.openReseller = async (d) => {
  await refreshResellers();
  const r = S.resellers.find((x) => x.id === d.id);
  if (!r) throw new Error('Revendedor no encontrado');
  openModal(r.username, `
    <div class="kv"><div>Estado</div><div><span class="badge ${RSTATUS[r.status][1]}">● ${RSTATUS[r.status][0]}</span></div>
      <div>Saldo</div><div><b>${r.credit_balance}</b> créditos</div><div>Clientes</div><div>${r.active_customers} activos de ${r.total_customers}</div>
      <div>Nombre</div><div>${esc(r.display_name || '-')}</div><div>WhatsApp</div><div>${esc(r.phone || '-')}</div><div>Alta</div><div>${fmtDate(r.created_at)}</div></div>
    <div class="actions"><button class="btn" data-act="go" data-href="#/clientes?r=${r.id}">👥 Ver clientes</button><button class="btn" data-act="go" data-href="#/movimientos?r=${r.id}">🧾 Ver movimientos</button></div>
    <form class="card" style="margin-top:14px" data-form="credits">
      <h3>Cargar / descontar créditos</h3><input type="hidden" name="resellerId" value="${r.id}">
      <div class="row"><div><label>Créditos (negativo para descontar)</label><input name="amount" type="number" required></div>
        <div><label>Origen</label>${select('source', [['manual_transfer', 'Transferencia'], ['manual_cash', 'Efectivo'], ['manual_usdt', 'USDT'], ['bonus', 'Bonificación'], ['manual_adjust', 'Ajuste / corrección']], 'manual_transfer')}</div></div>
      <label>Comprobante o nota (obligatorio)</label><input name="note" required minlength="3" placeholder="Ej: Transferencia BBVA #1234">
      <button class="btn primary block" type="submit">Aplicar</button></form>
    <form class="card" data-form="resellerState">
      <h3>Estado y límites</h3><input type="hidden" name="id" value="${r.id}">
      <label>Estado</label>${seg('status', [['active', 'Activo'], ['paused', 'Pausado'], ['blocked', 'Bloqueado']], r.status)}
      <label>Si lo pausás o bloqueás, sus clientes…</label>${select('suspendPolicy', [['keep_clients', 'siguen mirando hasta que venzan'], ['pause_network', 'se cortan hasta que lo reactives']], r.suspend_policy)}
      <label>Demos por día (vacío = general: ${S.settings.default_daily_demo_limit})</label><input name="dailyDemoLimit" type="number" min="0" value="${r.daily_demo_limit ?? ''}">
      <div class="row"><div><label>Nombre</label><input name="displayName" value="${esc(r.display_name || '')}"></div><div><label>WhatsApp</label><input name="phone" value="${esc(r.phone || '')}"></div></div>
      <label>Clave nueva (opcional, mínimo 8)</label><input name="password" autocomplete="new-password" minlength="8">
      <button class="btn primary block" type="submit">Guardar</button></form>`);
};
FORM.credits = async (d) => {
  const amount = Number(d.amount);
  if (!amount) throw new Error('Poné una cantidad distinta de 0');
  if (!confirm(`¿${amount > 0 ? 'Cargar' : 'Descontar'} ${Math.abs(amount)} crédito(s)?`)) return;
  const r = await POST('/api/owner/credits', { resellerId: d.resellerId, amount, source: d.source, note: d.note });
  toast(`Listo ✔. Saldo nuevo: ${r.balance}`, 'ok');
  await ACT.openReseller({ id: d.resellerId }); render();
};
FORM.resellerState = async (d) => {
  const body = { status: d.status, suspendPolicy: d.suspendPolicy, dailyDemoLimit: d.dailyDemoLimit === '' ? null : Number(d.dailyDemoLimit), displayName: d.displayName || null, phone: d.phone || null };
  if (d.password) body.password = d.password;
  await PATCH(`/api/owner/resellers/${d.id}`, body);
  toast('Guardado ✔', 'ok'); await ACT.openReseller({ id: d.id }); render();
};

// ---------- Transferencias ----------
function transferRows(rows, actions) {
  if (!rows.length) return '<div class="empty">No hay avisos.</div>';
  return `<div class="tablewrap"><table class="list resp"><thead><tr><th>Revendedor</th><th>Fecha</th><th>Medio</th><th>Pide</th><th>Monto</th><th></th></tr></thead><tbody>
    ${rows.map((t) => `<tr><td class="main-cell"><span class="cell-user">${avatar(t.reseller, true)}<b>${esc(t.reseller)}</b></span></td><td data-l="Fecha">${fmtDate(t.created_at)}</td>
      <td data-l="Medio"><span class="badge info">${METHODS[t.method]}</span>${t.reference ? ` <span class="muted small">${esc(t.reference)}</span>` : ''}</td>
      <td data-l="Pide"><b>${t.status === 'approved' ? `${t.credits_granted} (aprobado)` : t.credits_requested} cr.</b></td><td data-l="Monto">${money(t.amount_ars)}</td>
      <td>${actions ? `<span class="row-acts"><button class="btn sm ok" data-act="approveTr" data-id="${t.id}" data-cr="${t.credits_requested}" data-who="${esc(t.reseller)}">✓ Aprobar</button>
        <button class="btn sm danger" data-act="rejectTr" data-id="${t.id}">Rechazar</button></span>` : esc(t.resolution_note || '')}</td></tr>`).join('')}
  </tbody></table></div>`;
}
async function ownerTransfers(el, q) {
  const status = q.st || 'pending';
  const rows = await GET(`/api/owner/transfer-reports?status=${status}`);
  if (status === 'pending') pendingBadge = rows.length;
  renderNav('transferencias');
  el.innerHTML = `<div class="top"><div class="top-titles"><h2>Transferencias informadas</h2><p class="top-sub">Revisá los comprobantes antes de acreditar créditos</p></div>${pendingBadge ? `<span class="badge warn">${pendingBadge} pendientes</span>` : ''}</div>
    <div class="tabs">${[['pending', 'Pendientes'], ['approved', 'Aprobadas'], ['rejected', 'Rechazadas']].map(([k, l]) => `<button class="${k === status ? 'on' : ''}" data-act="tab" data-key="st" data-val="${k}">${l}</button>`).join('')}</div>
    <div class="card">${transferRows(rows, status === 'pending')}</div>`;
}
ACT.approveTr = (d) => openModal('Aprobar aviso de ' + d.who, `<form data-form="approveTr"><input type="hidden" name="id" value="${d.id}">
  <p class="small muted">Revisá que el dinero haya entrado antes de aprobar.</p>
  <label>Créditos a cargar</label><input name="credits" type="number" min="1" value="${d.cr}" required>
  <label>Nota (opcional)</label><input name="note">
  <button class="btn ok block" type="submit">Aprobar y cargar</button></form>`);
FORM.approveTr = async (d) => {
  const r = await POST(`/api/owner/transfer-reports/${d.id}/approve`, { credits: Number(d.credits), note: d.note || undefined });
  closeModal(); toast(`Aprobado ✔. Se cargaron ${r.credits} créditos (saldo ${r.balance})`, 'ok'); render();
};
ACT.rejectTr = async (d) => {
  const note = prompt('Motivo del rechazo (lo ve el revendedor):', 'No se encontró el pago');
  if (note === null) return;
  await POST(`/api/owner/transfer-reports/${d.id}/reject`, { note });
  toast('Rechazado', 'ok'); render();
};

// ---------- Movimientos ----------
async function ownerLedger(el, q) {
  if (!S.resellers) await refreshResellers();
  const params = new URLSearchParams({ limit: 500, ...(q.r ? { resellerId: q.r } : {}), ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}) });
  const rows = await GET(`/api/owner/ledger?${params}`);
  const tot = (pred) => rows.filter(pred).reduce((a, l) => a + l.amount, 0);
  el.innerHTML = `<div class="top"><div class="top-titles"><h2>Movimientos de créditos</h2><p class="top-sub">Historial inalterable de toda la red</p></div></div>
    <form class="row card" data-form="ledgerFilter">
      <div><label>Revendedor</label>${select('r', [['', 'Todos'], ...S.resellers.map((r) => [r.id, r.username])], q.r || '')}</div>
      <div><label>Desde</label><input type="date" name="from" value="${esc(q.from || '')}"></div>
      <div><label>Hasta (incluido)</label><input type="date" name="to" value="${esc(q.to || '')}"></div>
      <button class="btn primary shrink" type="submit" style="align-self:end">Filtrar</button></form>
    <div class="grid"><div class="card stat"><div class="n ok-txt">+${tot((l) => l.amount > 0)}</div><div class="l">créditos cargados</div></div>
      <div class="card stat"><div class="n neg">${tot((l) => l.amount < 0)}</div><div class="l">créditos usados / descontados</div></div></div>
    <div class="card">${ledgerTable(rows, { owner: true })}</div>
    <p class="small muted">El historial no se puede borrar ni modificar: las correcciones se hacen con un movimiento de ajuste.</p>`;
}
FORM.ledgerFilter = (d) => { location.hash = buildHash('movimientos', { r: d.r, from: d.from, to: d.to }); };

// ---------- Packs Mercado Pago ----------
async function ownerPacks(el) {
  const rows = await GET('/api/owner/packs');
  const midIdx = rows.length >= 3 ? 1 : -1;
  el.innerHTML = `<div class="top">
      <div class="top-titles"><h2>Packs de créditos (Mercado Pago)</h2><p class="top-sub">Configurá precios, créditos y visibilidad para tus revendedores</p></div>
      <button class="btn primary shrink" data-act="packForm">➕ Nuevo pack</button>
    </div>
    ${rows.length ? `<div class="pack-grid">
      ${rows.map((p, idx) => `<div class="pack-card click ${idx === midIdx ? 'featured' : ''}" data-act="packForm" data-id="${p.id}">
        <div>
          <div class="pack-top"><span class="pack-tier">${esc(p.tier || 'Pack')}</span>${p.active ? '<span class="badge ok">A la venta</span>' : '<span class="badge">Oculto</span>'}</div>
          <div class="pack-name">${esc(p.name)}</div>
          <div class="pack-cr">${p.credits} <span>cr. · ${money(p.price_ars)}</span></div>
          <div class="xs-txt muted" style="margin-top:4px">${money(p.price_ars / p.credits)} por crédito · Orden ${p.sort_order}</div>
        </div>
        <button class="btn sm block" style="margin-top:4px" type="button" data-act="packForm" data-id="${p.id}">✏️ Editar pack</button>
      </div>`).join('')}
    </div>` : '<div class="card"><div class="empty">No hay packs. Sugerencia: Inicial 10, Plata 30 y Oro 100 créditos.</div></div>'}`;
  window.__packs = rows;
}
ACT.packForm = (d) => {
  const p = (window.__packs || []).find((x) => x.id === d.id) || { name: '', tier: '', credits: '', price_ars: '', active: true, sort_order: 0 };
  openModal(p.id ? 'Editar pack' : 'Nuevo pack', `<form data-form="pack"><input type="hidden" name="id" value="${p.id || ''}">
    <div class="row"><div><label>Nombre</label><input name="name" required value="${esc(p.name)}" placeholder="Pack Plata"></div><div><label>Nivel</label><input name="tier" value="${esc(p.tier || '')}" placeholder="Plata"></div></div>
    <div class="row"><div><label>Créditos</label><input name="credits" type="number" min="1" required value="${p.credits}"></div><div><label>Precio total ($)</label><input name="priceArs" type="number" min="1" step="0.01" required value="${p.price_ars}"></div></div>
    <div class="row"><div><label>Orden</label><input name="sortOrder" type="number" value="${p.sort_order}"></div><div><label class="check" style="margin-top:30px"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> A la venta</label></div></div>
    <button class="btn primary block" type="submit">Guardar</button></form>`);
};
FORM.pack = async (d) => {
  const body = { name: d.name, tier: d.tier || null, credits: Number(d.credits), priceArs: Number(d.priceArs), active: d.active, sortOrder: Number(d.sortOrder) || 0 };
  if (d.id) await PATCH(`/api/owner/packs/${d.id}`, body); else await POST('/api/owner/packs', body);
  closeModal(); toast('Pack guardado ✔', 'ok'); render();
};

// =====================================================================
// Contenido (Catálogo paginado, Categorías editables, Import M3U Auto + Limpiador caídos)
// =====================================================================
const CONTENT_PAGE_SIZE = 50;
let importPollTimer = null;
function stopImportPoll() {
  if (importPollTimer) { clearInterval(importPollTimer); importPollTimer = null; }
}
function fmtDuration(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60), r = s % 60;
  return r ? `${m} min ${r} s` : `${m} min`;
}
function offlineReasonsHtml(reasons) {
  const entries = Object.entries(reasons || {}).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return '';
  return `<p class="small muted" style="margin:0 0 6px">Motivos de omisión: ${entries.map(([k, v]) => `${esc(k)} (<b>${nf(v)}</b>)`).join(' · ')}</p>`;
}
function byTypePillsHtml(byType) {
  if (!byType) return '';
  const parts = [];
  if (byType.live) parts.push(`<span class="badge info">📺 ${nf(byType.live)} TV</span>`);
  if (byType.movie) parts.push(`<span class="badge info">🎬 ${nf(byType.movie)} Películas</span>`);
  if (byType.series) parts.push(`<span class="badge info">🎞️ ${nf(byType.series)} Series</span>`);
  return parts.length ? `<div class="chips" style="margin:0 0 8px">${parts.join('')}</div>` : '';
}

// Clasificador local liviano (espejo del backend) para vista previa instantánea antes de importar M3U
const CL_VOD_EXT = /\.(mp4|mkv|avi|m4v|mov|webm|flv)(\?|$)/i;
const CL_LIVE_247 = /\b24\s*\/\s*7\b|\b24\s*hs?\b|\b24\s*horas\b|\ben\s+vivo\b|\blive\s+tv\b|\btv\s+en\s+vivo\b|\bcanal(?:es)?\s+(?:de\s+)?(?:cine|pel[ií]culas?|series?)\b/i;
const CL_SER_GRP = /\b(series?|temporadas?|novelas?|telenovelas?|doramas?|k-?dramas?|animes?|miniseries?|docuseries?)\b/i;
const CL_MOV_GRP = /\b(pel[ií]culas?|movies?|vod|estrenos?|cine\s+vod|films?|box\s*office|taquilla)\b/i;
const CL_TV_GUARD = /\b(24\s*\/\s*7|24\s*hs?|tv|canales?|live|cable)\b/i;
function clientHasEpisode(title) {
  const raw = String(title || '').trim();
  return /^(.*?)[\s._\-|]*S\d{1,2}[\s._\-]*E\d{1,3}\b/i.test(raw)
    || /^(.*?)[\s._\-|]+\d{1,2}[xX]\d{1,3}\b/.test(raw)
    || /^(.*?)[\s._\-|]*(?:temporada|temp\.?|t)\s*\d{1,2}[\s._\-|]*(?:episodio|ep\.?|cap[ií]tulo|cap\.?|e)\s*\d{1,3}\b/i.test(raw)
    || /^(.*?)[\s._\-|]+(?:episodio|cap[ií]tulo|cap\.?)\s*\d{1,3}\b/i.test(raw);
}
function clientGuessType(entry, mode) {
  if (mode !== 'auto') return mode;
  const attrs = entry.attrs || {};
  const t = String(attrs.type || '').toLowerCase();
  if (t === 'live' || t === 'movie' || t === 'series') return t;
  const url = String(entry.url || ''), title = String(entry.title || ''), group = String(attrs['group-title'] || '');
  const hasVod = CL_VOD_EXT.test(url);
  const is247 = CL_LIVE_247.test(`${group} ${title}`);
  const isSerUrl = /\/series\//i.test(url);
  const isMovUrl = /\/(?:movie|movies|vod|peliculas|film)\//i.test(url);
  const hasEp = clientHasEpisode(title);
  if ((isSerUrl || hasEp) && !(is247 && !hasVod && !hasEp)) return 'series';
  if (is247 && !hasVod && !isMovUrl) return 'live';
  if (isMovUrl || hasVod) return (CL_SER_GRP.test(group) && !CL_TV_GUARD.test(group)) ? 'series' : 'movie';
  if (/\/live\//i.test(url)) return 'live';
  if (group) {
    if (CL_SER_GRP.test(group) && !CL_TV_GUARD.test(group)) return 'series';
    if (CL_MOV_GRP.test(group) && !CL_TV_GUARD.test(group)) return 'movie';
  }
  return 'live';
}
function parseM3UPreview(text, mode) {
  const lines = String(text || '').split(/\r?\n/);
  let cur = null;
  const stats = { total: 0, live: 0, movie: 0, series: 0, cats: new Set() };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const attrs = {};
      for (const m of line.matchAll(/([a-zA-Z0-9-]+)="([^"]*)"/g)) attrs[m[1].toLowerCase()] = m[2];
      const comma = line.lastIndexOf(',');
      cur = { title: comma >= 0 ? line.slice(comma + 1).trim() : '', attrs };
    } else if (line.startsWith('#')) {
      continue;
    } else if (cur) {
      const t = clientGuessType({ ...cur, url: line }, mode);
      stats.total++;
      stats[t]++;
      const g = cur.attrs['group-title'] || 'General';
      stats.cats.add(`${t}|${g}`);
      cur = null;
    }
  }
  return { total: stats.total, live: stats.live, movie: stats.movie, series: stats.series, categories: stats.cats.size };
}

function renderImportJobHtml(job) {
  if (!job) return '';
  const isScan = job.kind === 'scan';
  const srcLabel = isScan ? 'Escaneo de caídos' : (job.source === 'xtream' ? 'Importación Xtream Codes' : 'Importación M3U');
  const secLabel = job.defaultType === 'auto' ? 'Automático / Todo' : (TYPES[job.defaultType] || job.defaultType);
  const running = job.status === 'running';
  const badge = running
    ? '<span class="badge info">⏳ En curso</span>'
    : job.status === 'done'
      ? '<span class="badge ok">✔ Completada</span>'
      : job.status === 'cancelled'
        ? '<span class="badge warn">⏹ Cancelada</span>'
        : '<span class="badge bad">❌ Error</span>';
  const totalWork = job.toCheck > 0 ? job.toCheck : job.entries;
  const doneWork = job.toCheck > 0 ? job.checked : job.processed;
  let speedEta = '';
  if (running && job.ratePerSec > 0) {
    speedEta = ` · <b>${job.ratePerSec}</b>/s`;
    if (totalWork > doneWork) speedEta += ` · ~${fmtDuration((totalWork - doneWork) / job.ratePerSec)} restantes`;
  }
  const progressLine = job.toCheck > 0
    ? `<b>${nf(job.checked)}</b> de <b>${nf(job.toCheck)}</b> enlaces verificados online (<b>${job.percent || 0}%</b>)`
    : `<b>${nf(job.processed)}</b> de <b>${nf(job.entries)}</b> entradas procesadas (<b>${job.percent || 0}%</b>)`;

  const summaryLine = isScan
    ? `<b>${nf(job.online)}</b> online · <span class="badge ${job.offline ? 'bad' : 'ok'}">${nf(job.offline)} caídos</span>${job.hidden ? ` · <b>${nf(job.hidden)}</b> en mantenimiento` : ''}${job.deleted ? ` · <b>${nf(job.deleted)}</b> eliminados` : ''}`
    : `<b>${nf(job.inserted)}</b> nuevos · <b>${nf(job.updated)}</b> actualizados${job.skipped ? ` · <b>${nf(job.skipped)}</b> duplicados` : ''}${job.offline ? ` · <span class="badge bad">${nf(job.offline)} caídos omitidos</span>` : ''}${job.hidden ? ` · <b>${nf(job.hidden)}</b> ocultos` : ''}`;

  return `<div class="card accent" id="importJobCard">
      <div class="top" style="margin-bottom:6px">
        <h3 style="margin:0;flex:1">${isScan ? '🧹' : '📡'} ${srcLabel} (${secLabel}) ${badge}</h3>
        <div class="row-acts shrink">
          ${running
            ? `<button class="btn sm danger" type="button" data-act="cancelImportJob" data-id="${esc(job.id)}">⏹ Cancelar</button>`
            : `<button class="btn sm" type="button" data-act="dismissImportJob" data-id="${esc(job.id)}">Cerrar</button>`}
        </div>
      </div>
      <div class="prog-bar"><div class="prog-fill" style="width:${job.percent || 0}%"></div></div>
      <p class="small" style="margin:4px 0 6px">${progressLine} · Transcurrido: ${fmtDuration(job.elapsedSeconds)}${speedEta}</p>
      <p class="small" style="margin:0 0 6px">${summaryLine}</p>
      ${byTypePillsHtml(job.byType)}
      ${offlineReasonsHtml(job.offlineReasons)}
      ${running ? `<p class="small muted" style="margin:0">${isScan ? 'Analizando tu catálogo en segundo plano con flujo continuo. Podés seguir usando el panel.' : 'Los canales que dan online se van guardando en lotes continuos. Podés seguir usando el panel mientras avanza.'}</p>` : ''}
      ${job.error ? `<p class="small neg" style="margin:4px 0 0">${esc(job.error)}</p>` : ''}
      ${!running && job.offlineSamples?.length ? `<details><summary class="small muted" style="cursor:pointer">Ver muestra de caídos (${job.offlineSamples.length}${job.offline > job.offlineSamples.length ? ` de ${nf(job.offline)}` : ''})</summary>
        <ul class="small muted" style="margin:6px 0 0;padding-left:18px">${job.offlineSamples.map((x) => `<li><b>${esc(x.title)}</b> — ${esc(x.reason)}</li>`).join('')}</ul>
      </details>` : ''}
    </div>`;
}

function startImportPoll(jobId) {
  stopImportPoll();
  if (!jobId) return;
  importPollTimer = setInterval(async () => {
    if (!S.token || parseHash().route !== 'contenido') { stopImportPoll(); return; }
    try {
      const job = await GET(`/api/owner/catalog/import-jobs/${jobId}`);
      window.__activeImportJob = job;
      const host = $('#importJobHost');
      if (host) host.innerHTML = renderImportJobHtml(job);
      if (job.status !== 'running') {
        stopImportPoll();
        window.__lastImportReport = null;
        if (job.status === 'done') {
          if (job.kind === 'scan') {
            toast(`Escaneo finalizado ✔ ${job.online} online, ${job.offline} caídos${job.hidden ? ` (${job.hidden} en mantenimiento)` : ''}${job.deleted ? ` (${job.deleted} eliminados)` : ''}`, 'ok');
          } else {
            toast(`Importación finalizada ✔ ${job.inserted} nuevos, ${job.updated} actualizados${job.skipped ? `, ${job.skipped} duplicados` : ''}${job.offline ? `, ${job.offline} caídos omitidos` : ''}`, 'ok');
          }
        } else if (job.status === 'cancelled') {
          toast(job.kind === 'scan' ? 'Escaneo cancelado.' : `Importación cancelada. Se guardaron ${job.inserted} contenidos.`, 'ok');
        } else if (job.status === 'error') {
          toast(`Error: ${job.error || 'fallo inesperado'}`, 'bad');
        }
        render();
      }
    } catch {
      stopImportPoll();
    }
  }, 1400);
}

async function ownerContent(el, q) {
  stopImportPoll();
  const activeView = ['catalogo', 'categorias', 'importar'].includes(q.v) ? q.v : 'catalogo';
  const reqPage = Math.max(Number(q.p) || 1, 1);
  const activeStatus = ['active', 'hidden', 'featured', 'no_tmdb'].includes(q.st) ? q.st : '';
  const itemParams = new URLSearchParams({
    paged: '1',
    limit: String(CONTENT_PAGE_SIZE),
    offset: String((reqPage - 1) * CONTENT_PAGE_SIZE),
    ...(q.s ? { search: q.s } : {}),
    ...(q.c ? { categoryId: q.c } : {}),
    ...(!q.c && q.t ? { type: q.t } : {}),
    ...(activeStatus ? { status: activeStatus } : {}),
  });
  const [cats, pagedRes, activeJobRes] = await Promise.all([
    GET('/api/owner/catalog/categories'),
    activeView === 'catalogo' ? GET(`/api/owner/catalog/items?${itemParams}`) : Promise.resolve({ items: [], total: 0 }),
    GET('/api/owner/catalog/import-jobs/active').catch(() => ({ job: null })),
  ]);
  const pageItems = Array.isArray(pagedRes) ? pagedRes : (pagedRes.items || []);
  const totalFiltered = Array.isArray(pagedRes) ? pagedRes.length : Number(pagedRes.total || 0);
  const totalPages = Math.max(1, Math.ceil(totalFiltered / CONTENT_PAGE_SIZE));
  const page = Math.min(reqPage, totalPages);

  window.__cats = cats;
  window.__items = pageItems;
  window.__activeImportJob = activeJobRes?.job || null;
  window.__selectAllFiltered = false;
  const activeCat = q.c ? cats.find((c) => c.id === q.c) : null;
  const activeType = activeCat ? '' : (q.t || '');
  const catTypeFilter = ['live', 'movie', 'series'].includes(q.ct) ? q.ct : '';
  const defType = activeCat?.type || q.t || catTypeFilter || 'live';
  const hasFilter = Boolean(q.c || q.s || q.t || activeStatus);
  window.__contentFilter = { categoryId: q.c || '', type: activeType || '', search: q.s || '', status: activeStatus || '', total: totalFiltered };

  const counts = { live: 0, movie: 0, series: 0, liveCats: 0, movieCats: 0, seriesCats: 0 };
  for (const c of cats) {
    const n = Number(c.items || 0);
    if (c.type === 'live') { counts.live += n; counts.liveCats++; }
    else if (c.type === 'movie') { counts.movie += n; counts.movieCats++; }
    else if (c.type === 'series') { counts.series += n; counts.seriesCats++; }
  }
  const totalCatalogItems = counts.live + counts.movie + counts.series;
  const hasAnything = totalCatalogItems > 0 || cats.length > 0 || pageItems.length > 0;
  const filteredCats = catTypeFilter ? cats.filter((c) => c.type === catTypeFilter) : cats;

  const rep = window.__activeImportJob ? null : window.__lastImportReport;
  const reportHtml = rep ? `<div class="card accent" id="importReport">
      <div class="top" style="margin-bottom:6px">
        <h3 style="margin:0;flex:1">📊 Resultado de la última importación</h3>
        <button class="btn sm shrink" type="button" data-act="dismissImportReport">Cerrar</button>
      </div>
      <p class="small" style="margin:0 0 6px">
        <b>${nf(rep.inserted)}</b> nuevos · <b>${nf(rep.updated)}</b> actualizados${rep.skipped ? ` · <b>${nf(rep.skipped)}</b> duplicados omitidos` : ''}${rep.offline ? ` · <span class="badge bad">${nf(rep.offline)} caídos omitidos</span>` : ''}${rep.onlineChecked ? ` <span class="muted">(${nf(rep.onlineChecked)} enlaces verificados online)</span>` : ''}
      </p>
      ${byTypePillsHtml(rep.byType)}
      ${offlineReasonsHtml(rep.offlineReasons)}
      ${rep.offlineSamples?.length ? `<details open><summary class="small muted" style="cursor:pointer">Ver contenidos caídos omitidos (${rep.offlineSamples.length}${rep.offline > rep.offlineSamples.length ? ` de ${nf(rep.offline)}` : ''})</summary>
        <ul class="small muted" style="margin:6px 0 0;padding-left:18px">${rep.offlineSamples.map((x) => `<li><b>${esc(x.title)}</b> — ${esc(x.reason)}</li>`).join('')}</ul>
      </details>` : ''}
    </div>` : '';

  const catalogTabHtml = `<div class="card" id="itemsCard">
      ${activeCat ? `<div class="cat-banner">
        <div><b>📂 ${esc(activeCat.name)}</b> <span class="badge info">${TYPES[activeCat.type]}</span> <span class="badge">${nf(totalFiltered)}</span></div>
        <div class="row-acts">
          <button class="btn sm" data-act="editCategoryModal" data-id="${activeCat.id}">✏️ Renombrar</button>
          <button class="btn sm" data-act="scanOfflineModal" data-cat="${activeCat.id}">🧹 Limpiar caídos</button>
          <button class="btn sm danger" data-act="deleteCategory" data-id="${activeCat.id}" data-name="${esc(activeCat.name)}" data-items="${activeCat.items}">🗑️ Eliminar</button>
          <button class="btn sm" data-act="go" data-href="#/contenido">✕ Ver todos</button>
        </div>
      </div>` : ''}
      <div class="top" style="margin-bottom:8px">
        <div class="tabs" style="margin:0;flex:1">
          ${[['', 'Todos'], ['live', '📺 TV en vivo'], ['movie', '🎬 Películas'], ['series', '🎞️ Series']].map(([k, l]) =>
            `<button class="${!activeCat && activeType === k ? 'on' : ''}" data-act="contentType" data-val="${k}">${l}</button>`).join('')}
        </div>
        ${!activeCat && hasFilter ? '<button class="btn sm shrink" data-act="go" data-href="#/contenido">✕ Limpiar filtros</button>' : ''}
      </div>
      <div class="status-pills">
        ${[['', 'Todos los estados'], ['active', '🟢 Al aire'], ['hidden', '⏸️ En mantenimiento'], ['featured', '★ Destacados'], ['no_tmdb', '🖼️ Sin portada TMDB']].map(([k, l]) =>
          `<button type="button" class="${activeStatus === k ? 'on' : ''}" data-act="contentStatus" data-val="${k}">${l}</button>`).join('')}
      </div>
      <form class="row" data-form="itemSearch" style="margin-bottom:12px">
        <input name="s" placeholder="Buscar canal, película o serie…" value="${esc(q.s || '')}">
        ${cats.length ? select('c', [['', 'Todas las categorías'], ...cats.map((c) => [c.id, `${c.name} · ${TYPES[c.type]} (${c.items})`])], q.c || '', 'id="contentCatFilter"') : '<input type="hidden" name="c" value="">'}
        <input type="hidden" name="t" value="${esc(activeType)}">
        <input type="hidden" name="st" value="${esc(activeStatus)}">
        <button class="btn shrink" type="submit">🔍 Buscar</button>
      </form>
      ${pageItems.length ? `<div id="bulkBar" class="bulk-bar">
        <div class="row-acts">
          <label class="check"><input type="checkbox" id="selPageItems"> Seleccionar ${totalFiltered > pageItems.length ? `página (${pageItems.length})` : `todos (${pageItems.length})`}</label>
          ${totalFiltered > pageItems.length ? `<button class="btn sm" type="button" id="selAllFilteredBtn" data-act="selectAllFiltered">☑️ Seleccionar todos (${nf(totalFiltered)})</button>` : ''}
          <span class="small muted"><b id="bulkCount">0</b> seleccionados</span>
        </div>
        <div class="row-acts">
          <button class="btn sm primary" type="button" id="bulkMoveBtn" data-act="moveItemsModal" disabled>📂 Mover</button>
          <button class="btn sm" type="button" id="bulkHideBtn" data-act="bulkStatus" data-hidden="true" disabled>⏸️ Mantenimiento</button>
          <button class="btn sm" type="button" id="bulkShowBtn" data-act="bulkStatus" data-hidden="false" disabled>▶️ Al aire</button>
          <button class="btn sm" type="button" id="bulkCheckBtn" data-act="bulkCheckOnline" disabled>📡 Probar</button>
          <button class="btn sm danger" type="button" id="bulkDeleteBtn" data-act="bulkDeleteItems" disabled>🗑️ Eliminar</button>
          <button class="btn sm hidden" type="button" id="bulkClearBtn" data-act="clearSelection">Limpiar</button>
        </div>
      </div>
      <div class="tablewrap"><table class="list resp"><thead><tr><th class="chk-col"><input type="checkbox" id="selAllItems" aria-label="Seleccionar todos"></th><th>Título</th><th>Tipo</th><th>Destacado</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
        ${pageItems.map((i) => `<tr>
          <td class="chk-col" data-l="Elegir"><input type="checkbox" class="item-chk" value="${i.id}" aria-label="Seleccionar ${esc(i.title)}"></td>
          <td class="main-cell">${i.logo_url ? `<img class="item-logo" src="${esc(i.logo_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}${esc(i.title)}${!activeCat && i.category_name ? ` <span class="muted small">· ${esc(i.category_name)}</span>` : ''}</td>
          <td data-l="Tipo"><span class="badge">${TYPES[i.type]}</span></td>
          <td data-l="Destacado"><button class="btn xs ${i.featured ? 'primary' : ''}" data-act="toggleItem" data-id="${i.id}" data-field="featured" data-val="${!i.featured}">${i.featured ? '★ Destacado' : '☆'}</button></td>
          <td data-l="Estado"><button class="btn xs ${i.hidden ? 'danger' : 'ok'}" data-act="toggleItem" data-id="${i.id}" data-field="hidden" data-val="${!i.hidden}">${i.hidden ? 'En mantenimiento' : 'Al aire'}</button></td>
          <td data-l="Acciones"><span class="row-acts">
            <button class="btn xs" data-act="checkItemOnline" data-id="${i.id}" data-title="${esc(i.title)}" title="Verificar si este stream está online">📡 Probar</button>
            ${i.type !== 'live' ? `<button class="btn xs" data-act="enrichItem" data-id="${i.id}" title="Buscar portada, sinopsis y reparto en TMDB">✨ TMDB</button>` : ''}
            <button class="btn xs" data-act="moveItemsModal" data-id="${i.id}" title="Mover a otra categoría">📂 Mover</button>
            <button class="btn xs" data-act="itemForm" data-id="${i.id}" title="Editar canal">✏️ Editar</button>
            <button class="btn xs danger" data-act="deleteItem" data-id="${i.id}" data-title="${esc(i.title)}" title="Eliminar canal">🗑️ Eliminar</button>
          </span></td></tr>`).join('')}
      </tbody></table></div>
      ${totalPages > 1 ? `<div class="actions" style="justify-content:space-between;align-items:center">
        <button class="btn sm" data-act="contentPage" data-p="${page - 1}" ${page <= 1 ? 'disabled' : ''}>← Anterior</button>
        <span class="small muted">Página ${page} de ${totalPages} (${nf(totalFiltered)} resultados)</span>
        <button class="btn sm" data-act="contentPage" data-p="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>Siguiente →</button>
      </div>` : `<div class="hint" style="margin-top:8px">Mostrando ${nf(pageItems.length)} de ${nf(totalFiltered)} resultados.</div>`}`
      : `<div class="empty">${hasFilter ? 'No hay canales para este filtro.' : 'Todavía no hay canales cargados.'}<div class="actions" style="justify-content:center">
          <button class="btn primary sm" data-act="itemForm" data-cat="${esc(q.c || '')}" data-type="${esc(defType)}">+ Agregar canal${activeCat ? ' acá' : ''}</button>
          ${!hasFilter ? '<button class="btn sm" data-act="contentView" data-v="importar">📥 Importar lista M3U / Xtream</button>' : ''}
        </div></div>`}
    </div>`;

  const categoriesTabHtml = `<div class="card" id="catsCard">
      <div class="top" style="margin-bottom:10px">
        <h3 style="margin:0;flex:1">🗂️ Categorías <span class="badge">${filteredCats.length}</span></h3>
        <button class="btn sm primary shrink" data-act="newCategoryForm" data-type="${esc(defType)}">+ Nueva categoría</button>
      </div>
      <div class="tabs">
        ${[['', `Todas (${cats.length})`], ['live', `📺 TV en vivo (${counts.liveCats})`], ['movie', `🎬 Películas (${counts.movieCats})`], ['series', `🎞️ Series (${counts.seriesCats})`]].map(([k, l]) =>
          `<button class="${catTypeFilter === k ? 'on' : ''}" data-act="catType" data-val="${k}">${l}</button>`).join('')}
      </div>
      ${filteredCats.length ? `<div class="tablewrap"><table class="list resp"><thead><tr><th>Categoría</th><th>Sección</th><th>Contenidos</th><th>Orden</th><th>Visible</th><th>Acciones</th></tr></thead><tbody>
      ${filteredCats.map((c) => `<tr class="${q.c === c.id ? 'cat-on' : ''}"><td class="main-cell"><a href="${buildHash('contenido', { c: c.id })}" data-cat-link="${c.id}">${esc(c.name)}</a></td><td data-l="Sección"><span class="badge">${TYPES[c.type]}</span></td><td data-l="Contenidos"><b>${nf(c.items)}</b></td>
        <td data-l="Orden"><input type="number" style="width:80px" value="${c.sort_order}" data-cat-order="${c.id}"></td>
        <td data-l="Visible"><button class="btn xs ${c.hidden ? '' : 'ok'}" data-act="toggleCat" data-id="${c.id}" data-hidden="${c.hidden}">${c.hidden ? 'Oculta' : 'Visible'}</button></td>
        <td data-l="Acciones"><span class="row-acts">
          <button class="btn xs" data-act="openCategory" data-id="${c.id}">👁️ Ver</button>
          <button class="btn xs" data-act="editCategoryModal" data-id="${c.id}" title="Renombrar categoría">✏️ Renombrar</button>
          ${cats.length > 1 ? `<button class="btn xs" data-act="mergeCategoryModal" data-id="${c.id}" title="Fusionar en otra categoría">🔀 Fusionar</button>` : ''}
          <button class="btn xs danger" data-act="deleteCategory" data-id="${c.id}" data-name="${esc(c.name)}" data-items="${c.items}" title="Eliminar categoría">🗑️ Eliminar</button>
        </span></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">Todavía no hay categorías en esta sección. Creá una acá o importá una lista.</div>'}
    </div>`;

  const importTabHtml = `<div class="import-grid" id="importWrap">
      <form class="card" data-form="importM3U" data-live="importM3U" data-cur-type="auto" id="m3uForm">
        <h3>📥 Importar lista M3U</h3>
        <p class="small muted" style="margin:0 0 8px">Subí un archivo, pegá un link o el texto M3U. Las direcciones reales nunca llegan a los clientes.</p>
        <label>Origen</label>${seg('src', [['file', 'Archivo'], ['url', 'URL'], ['text', 'Pegar texto']], 'file')}
        <div data-src="file"><label>Archivo .m3u / .m3u8</label><input type="file" name="file" id="m3uFileInput" accept=".m3u,.m3u8,audio/x-mpegurl,text/plain"></div>
        <div data-src="url" class="hidden"><label>URL de la lista</label><input name="m3uUrl" type="url" placeholder="https://..."></div>
        <div data-src="text" class="hidden"><label>Contenido</label><textarea name="m3uText" id="m3uTextInput" placeholder="#EXTM3U ..."></textarea></div>
        <div id="m3uPreviewBox" class="m3u-preview hidden"></div>
        <div class="row">
          <div><label>Clasificación / Sección</label>${select('defaultType', [
            ['auto', '✨ Automático (separar TV, Películas y Series)'],
            ['live', '📺 Forzar todo en TV en vivo'],
            ['movie', '🎬 Forzar todo en Películas'],
            ['series', '🎞️ Forzar todo en Series'],
          ], 'auto')}</div>
          <div><label>Modo</label>${select('mode', [['merge', 'Sumar / actualizar'], ['replace', 'Reemplazar (solo esta sección)']], 'merge')}</div>
        </div>
        <div id="importCatWrap">
          <label>Categoría destino</label>
          <select name="importCat" id="importCatSel">${importCatOptionsHtml('auto')}</select>
          <div id="importAutoHint" class="hint">Separa automáticamente TV en vivo (incluyendo canales 24/7), Películas VOD y Series manteniendo las categorías del archivo M3U.</div>
        </div>
        <div id="importNewCatWrap" class="hidden">
          <label>Nombre de la categoría nueva</label>
          <input name="categoryName" maxlength="120" placeholder="Ej: Deportes HD, Cine 24/7, Terror…">
        </div>
        <div class="import-section">
          <label class="check"><input type="checkbox" name="skipDuplicates" checked> Verificar y omitir duplicados existentes</label>
          <label class="check"><input type="checkbox" name="verifyOnline" id="m3uVerifyChk" checked> 📡 Verificar si están online antes de agregar</label>
          <div id="m3uVerifyOpts" class="verify-opts">
            <div class="row">
              <div><label style="margin-top:0">Qué verificar online</label>${select('verifyScope', [['all', 'Todo (TV, Películas y Series)'], ['live', 'Solo TV en vivo (saltea VOD)']], 'all')}</div>
              <div><label style="margin-top:0">Velocidad del verificador</label>${select('verifySpeed', [['fast', '⚡ Rápido (recomendado)'], ['strict', '🐢 Estricto (1 conexión/servidor)']], 'fast')}</div>
            </div>
          </div>
        </div>
        <button class="btn primary block" type="submit">📥 Importar M3U</button>
      </form>

      <form class="card" data-form="importXtream" data-live="importXtream" data-cur-type="live" id="xtreamForm">
        <h3>🔌 Importar lista Xtream Codes</h3>
        <p class="small muted" style="margin:0 0 8px">Conectá un servidor Xtream (URL, usuario y clave) por sección separada. Las credenciales nunca se muestran a los clientes.</p>
        <label>URL del servidor Xtream</label>
        <input name="serverUrl" type="url" required placeholder="http://servidor.com:8080" autocomplete="off">
        <div class="row">
          <div><label>Usuario</label><input name="username" required autocomplete="off" autocapitalize="none" placeholder="Usuario Xtream"></div>
          <div><label>Clave</label><input name="password" type="password" required autocomplete="new-password" placeholder="Clave Xtream"></div>
        </div>
        <div class="row" style="align-items:end">
          <div><label>Sección a importar</label>${select('type', Object.entries(TYPES), 'live')}</div>
          <div data-xtype="live"><label>Formato TV en vivo</label>${select('liveFormat', [['m3u8', 'HLS (.m3u8 · recomendado)'], ['ts', 'MPEG-TS (.ts)']], 'm3u8')}</div>
          <div class="shrink"><button class="btn" type="button" id="xtreamInspectBtn">🔍 Conectar</button></div>
        </div>
        <div id="xtreamInfoMsg" class="hint hidden"></div>
        <div id="xtreamCatFilterWrap" class="hidden">
          <label>Filtrar categoría del servidor Xtream (opcional)</label>
          <select name="xtreamCategoryId" id="xtreamCatFilter"><option value="">Todas las categorías de esta sección</option></select>
        </div>
        <div class="row">
          <div><label>Categoría destino en AstralTV</label><select name="importCat" id="xtreamDestCatSel">${importCatOptionsHtml('live')}</select></div>
          <div><label>Modo</label>${select('mode', [['merge', 'Sumar / actualizar'], ['replace', 'Reemplazar (solo esta sección)']], 'merge')}</div>
        </div>
        <div id="xtreamNewCatWrap" class="hidden">
          <label>Nombre de la categoría nueva</label>
          <input name="categoryName" maxlength="120" placeholder="Ej: Deportes Xtream, Cine HD…">
        </div>
        <div class="import-section">
          <label class="check"><input type="checkbox" name="skipDuplicates" checked> Verificar y omitir duplicados existentes</label>
          <label class="check"><input type="checkbox" name="verifyOnline" id="xtreamVerifyChk" checked> 📡 Verificar si están online antes de agregar</label>
          <div id="xtreamVerifyOpts" class="verify-opts">
            <label style="margin-top:0">Velocidad del verificador</label>
            ${select('verifySpeed', [['fast', '⚡ Rápido (recomendado)'], ['strict', '🐢 Estricto (1 conexión/servidor)']], 'fast')}
          </div>
        </div>
        <button class="btn primary block" type="submit">🔌 Importar desde Xtream</button>
      </form>
    </div>`;

  el.innerHTML = `<div class="top">
      <div class="top-titles"><h2>Contenido</h2><p class="top-sub">Catálogo centralizado · URLs de origen ocultas para clientes</p></div>
      <div class="row-acts shrink">
        <button class="btn primary sm" data-act="itemForm" data-cat="${esc(q.c || '')}" data-type="${esc(defType)}">+ Agregar canal</button>
        ${hasAnything ? `<button class="btn sm" data-act="scanOfflineModal" data-cat="${esc(q.c || '')}">🧹 Limpiar caídos</button>` : ''}
        ${hasAnything ? '<button class="btn sm" data-act="enrichCatalogModal">✨ Portadas TMDB</button>' : ''}
        ${hasAnything ? `<button class="btn sm danger" data-act="clearCatalogModal" data-cat="${esc(q.c || '')}">🗑️ Eliminar todos</button>` : ''}
      </div>
    </div>

    <div class="content-kpis">
      <button type="button" class="kpi-card ${activeView === 'catalogo' && activeType === 'live' ? 'on' : ''}" data-act="contentType" data-val="live">
        <div class="kpi-top"><span>📺 TV en vivo</span></div>
        <div class="kpi-val">${nf(counts.live)}</div>
        <div class="kpi-sub">${plural(counts.liveCats, 'categoría', 'categorías')}</div>
      </button>
      <button type="button" class="kpi-card ${activeView === 'catalogo' && activeType === 'movie' ? 'on' : ''}" data-act="contentType" data-val="movie">
        <div class="kpi-top"><span>🎬 Películas</span></div>
        <div class="kpi-val">${nf(counts.movie)}</div>
        <div class="kpi-sub">${plural(counts.movieCats, 'categoría', 'categorías')}</div>
      </button>
      <button type="button" class="kpi-card ${activeView === 'catalogo' && activeType === 'series' ? 'on' : ''}" data-act="contentType" data-val="series">
        <div class="kpi-top"><span>🎞️ Series</span></div>
        <div class="kpi-val">${nf(counts.series)}</div>
        <div class="kpi-sub">${plural(counts.seriesCats, 'categoría', 'categorías')}</div>
      </button>
      <button type="button" class="kpi-card ${activeView === 'categorias' ? 'on' : ''}" data-act="contentView" data-v="categorias">
        <div class="kpi-top"><span>🗂️ Categorías</span></div>
        <div class="kpi-val">${nf(cats.length)}</div>
        <div class="kpi-sub">${nf(totalCatalogItems)} contenidos totales</div>
      </button>
    </div>

    <div id="importJobHost">${renderImportJobHtml(window.__activeImportJob)}</div>
    ${reportHtml}

    <div class="subnav" role="tablist">
      <button type="button" class="${activeView === 'catalogo' ? 'on' : ''}" data-act="contentView" data-v="catalogo">📺 Catálogo <span class="badge">${nf(totalCatalogItems)}</span></button>
      <button type="button" class="${activeView === 'categorias' ? 'on' : ''}" data-act="contentView" data-v="categorias">🗂️ Categorías <span class="badge">${cats.length}</span></button>
      <button type="button" class="${activeView === 'importar' ? 'on' : ''}" data-act="contentView" data-v="importar">📥 Importar M3U / Xtream</button>
    </div>

    ${activeView === 'catalogo' ? catalogTabHtml : activeView === 'categorias' ? categoriesTabHtml : importTabHtml}`;

  $$('.item-logo', el).forEach((img) => img.addEventListener('error', () => img.remove()));
  const syncBulk = () => {
    const chks = $$('.item-chk', el);
    const checkedCount = chks.filter((x) => x.checked).length;
    if (checkedCount < chks.length) window.__selectAllFiltered = false;
    const totalSel = window.__selectAllFiltered ? (window.__contentFilter?.total || checkedCount) : checkedCount;
    const bar = $('#bulkBar', el);
    if (bar) bar.classList.toggle('active', totalSel > 0);
    const cnt = $('#bulkCount', el);
    if (cnt) cnt.textContent = window.__selectAllFiltered ? `TODOS (${nf(totalSel)})` : String(totalSel);
    for (const id of ['#bulkMoveBtn', '#bulkHideBtn', '#bulkShowBtn', '#bulkDeleteBtn']) {
      const btn = $(id, el);
      if (btn) btn.disabled = totalSel === 0;
    }
    const chkBtn = $('#bulkCheckBtn', el);
    if (chkBtn) chkBtn.disabled = checkedCount === 0 || window.__selectAllFiltered;
    const clearBtn = $('#bulkClearBtn', el);
    if (clearBtn) clearBtn.classList.toggle('hidden', totalSel === 0);
    for (const master of [$('#selAllItems', el), $('#selPageItems', el)]) {
      if (!master) continue;
      master.checked = chks.length > 0 && checkedCount === chks.length;
      master.indeterminate = checkedCount > 0 && checkedCount < chks.length;
    }
  };
  window.__syncBulk = syncBulk;
  const togglePageAll = (checked) => {
    window.__selectAllFiltered = false;
    $$('.item-chk', el).forEach((c) => { c.checked = checked; });
    syncBulk();
  };
  $('#selAllItems', el)?.addEventListener('change', (e) => togglePageAll(e.target.checked));
  $('#selPageItems', el)?.addEventListener('change', (e) => togglePageAll(e.target.checked));
  $$('.item-chk', el).forEach((c) => c.addEventListener('change', syncBulk));
  $('#contentCatFilter', el)?.addEventListener('change', (e) => {
    const cid = e.target.value;
    location.hash = buildHash('contenido', { c: cid, s: q.s || '', st: activeStatus || '' });
  });
  $$('[data-cat-order]').forEach((inp) => inp.addEventListener('change', async () => {
    try { await PATCH(`/api/owner/catalog/categories/${inp.dataset.catOrder}`, { sortOrder: Number(inp.value) || 0 }); toast('Orden guardado ✔', 'ok'); } catch (err) { toast(err.message, 'bad'); }
  }));

  // Vista previa instantánea al seleccionar archivo M3U o pegar texto
  const mForm = $('#m3uForm', el);
  if (mForm) {
    window.__m3uPreviewText = '';
    const updateM3UPreview = () => {
      const box = $('#m3uPreviewBox', mForm);
      if (!box) return;
      const d = formData(mForm);
      const raw = d.src === 'text' ? (mForm.elements.m3uText?.value || '') : (d.src === 'file' ? (window.__m3uPreviewText || '') : '');
      if (!raw || raw.length < 10) { box.classList.add('hidden'); box.innerHTML = ''; return; }
      const st = parseM3UPreview(raw, d.defaultType || 'auto');
      if (!st.total) {
        box.innerHTML = '⚠️ No se detectaron entradas <code>#EXTINF</code> válidas todavía.';
        box.classList.remove('hidden');
        return;
      }
      box.innerHTML = `<div><b>✨ Vista previa detectada (${nf(st.total)} contenidos · ${nf(st.categories)} categorías):</b></div>
        <div class="m3u-preview-pills">
          ${st.live ? `<span class="badge ok">📺 ${nf(st.live)} TV en vivo</span>` : ''}
          ${st.movie ? `<span class="badge info">🎬 ${nf(st.movie)} Películas</span>` : ''}
          ${st.series ? `<span class="badge demo">🎞️ ${nf(st.series)} episodios de Series</span>` : ''}
        </div>`;
      box.classList.remove('hidden');
    };
    window.__updateM3UPreview = updateM3UPreview;
    let pvTimer = null;
    $('#m3uTextInput', mForm)?.addEventListener('input', (ev) => {
      clearTimeout(pvTimer);
      if ((ev.target.value || '').length <= 200000) updateM3UPreview();
      else pvTimer = setTimeout(updateM3UPreview, 150);
    });
    $('#m3uFileInput', mForm)?.addEventListener('change', async (ev) => {
      const file = ev.target.files?.[0];
      if (!file) { window.__m3uPreviewText = ''; updateM3UPreview(); return; }
      if (file.size <= 15 * 1024 * 1024) {
        window.__m3uPreviewText = await file.text();
        updateM3UPreview();
      } else {
        const box = $('#m3uPreviewBox', mForm);
        if (box) { box.textContent = `Archivo seleccionado: ${file.name} (${(file.size / 1048576).toFixed(1)} MB). Se analizará al importar.`; box.classList.remove('hidden'); }
      }
    });
    LIVE.importM3U(mForm);
  }

  const xForm = $('#xtreamForm', el);
  if (xForm) {
    LIVE.importXtream(xForm);
    $('#xtreamInspectBtn', xForm)?.addEventListener('click', async () => {
      const d = formData(xForm);
      const msg = $('#xtreamInfoMsg', xForm);
      const btn = $('#xtreamInspectBtn', xForm);
      if (!d.serverUrl || !d.username || !d.password) {
        msg.textContent = 'Completá servidor, usuario y clave Xtream primero.';
        msg.className = 'hint';
        return;
      }
      btn.disabled = true;
      msg.textContent = 'Conectando con el servidor Xtream…';
      msg.className = 'hint';
      try {
        const r = await POST('/api/owner/catalog/xtream/inspect', {
          serverUrl: d.serverUrl, username: d.username, password: d.password, type: d.type,
        });
        const exp = r.account?.expDate ? ` · Vence ${fmtDay(r.account.expDate)}` : '';
        const cons = r.account?.maxConnections ? ` · Máx. ${r.account.maxConnections} con.` : '';
        msg.innerHTML = `<span class="badge ok">✔ Conectado</span> Estado: <b>${esc(r.account?.status || 'Activo')}</b>${exp}${cons} · <b>${r.categories.length}</b> categorías de ${TYPES[r.type]}.`;
        const sel = $('#xtreamCatFilter', xForm);
        sel.innerHTML = [['', `Todas las categorías de ${TYPES[r.type]} (${r.categories.length})`], ...r.categories.map((c) => [c.id, c.name])]
          .map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
        $('#xtreamCatFilterWrap', xForm).classList.remove('hidden');
      } catch (err) {
        msg.innerHTML = `<span class="badge bad">❌ Error</span> ${esc(err.message)}`;
        $('#xtreamCatFilterWrap', xForm).classList.add('hidden');
      } finally {
        btn.disabled = false;
      }
    });
  }
  if (window.__activeImportJob?.status === 'running') startImportPoll(window.__activeImportJob.id);
}

function importCatOptionsHtml(type) {
  if (type === 'auto') {
    return '<option value="__m3u__" selected>Usar las categorías del archivo M3U (separadas por sección)</option>';
  }
  const list = (window.__cats || []).filter((c) => c.type === type);
  return [
    ['__m3u__', 'Usar las categorías que trae la lista'],
    ...list.map((c) => [c.id, `Guardar todo en: ${c.name}`]),
    ['__new__', '➕ Crear categoría nueva para toda la lista…'],
  ].map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
}

function catOptionsHtml(type, selectedId) {
  const list = (window.__cats || []).filter((c) => c.type === type);
  const hasSelected = selectedId && list.some((c) => c.id === selectedId);
  const val = hasSelected ? selectedId : (list[0]?.id || '__new__');
  return {
    val,
    html: [...list.map((c) => [c.id, c.name]), ['__new__', '➕ Crear categoría nueva…']]
      .map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join(''),
  };
}

function updateLogoPreview(f) {
  const prev = $('#itemLogoPrev', f);
  if (!prev) return;
  const url = f.elements.logoUrl.value.trim();
  const img = prev.querySelector('img');
  if (!/^https?:\/\/.+/i.test(url)) { prev.classList.add('hidden'); img.removeAttribute('src'); return; }
  img.src = url;
  prev.classList.remove('hidden');
}

ACT.itemForm = (d) => {
  const existing = d.id ? (window.__items || []).find((x) => x.id === d.id) : null;
  const it = existing || {
    id: '', type: d.type || 'live', title: '', source_url: '', category_id: d.cat || '',
    logo_url: '', tvg_id: '', featured: false, hidden: false, sort_order: '', metadata: {},
  };
  const m = it.metadata || {};
  const cats = catOptionsHtml(it.type, it.category_id);

  openModal(it.id ? `Editar: ${it.title}` : 'Agregar canal o contenido', `
    <form data-form="item" data-live="itemForm" data-cur-type="${esc(it.type)}">
      <input type="hidden" name="id" value="${esc(it.id)}">
      <label>Tipo</label>${seg('type', [['live', '📺 TV en vivo'], ['movie', '🎬 Película'], ['series', '🎞️ Serie']], it.type)}
      <label>Nombre</label>
      <input name="title" required maxlength="300" value="${esc(it.title)}" placeholder="Ej: ESPN HD">
      <label>URL del stream</label>
      <div class="row" style="align-items:center">
        <input name="sourceUrl" type="url" required value="${esc(it.source_url)}" placeholder="https://.../canal.m3u8">
        <button class="btn sm shrink" type="button" id="checkOnlineBtn">📡 Probar online</button>
      </div>
      <div id="onlineCheckMsg" class="hint hidden"></div>
      <div class="hint">Enlace directo (.m3u8, .ts, .mp4). Nunca se muestra a los clientes.</div>
      <label>Categoría</label>
      <select name="categoryId" id="itemCatSel">${cats.html}</select>
      <div id="itemNewCatWrap" class="${cats.val === '__new__' ? '' : 'hidden'}">
        <label>Nombre de la nueva categoría</label>
        <input name="categoryName" maxlength="120" placeholder="Ej: Deportes, Noticias, Cine…">
      </div>
      <label>Logo / póster (URL, opcional)</label>
      <input name="logoUrl" type="url" value="${esc(it.logo_url || '')}" placeholder="https://.../logo.png">
      <div id="itemLogoPrev" class="logo-prev hidden"><img alt="" referrerpolicy="no-referrer"><span class="small muted">Vista previa del logo</span></div>
      <div data-itype="series" class="${it.type === 'series' ? '' : 'hidden'}">
        <label>Nombre de la serie (opcional)</label><input name="series" value="${esc(m.series || '')}" placeholder="Ej: Mi Serie">
        <div class="row">
          <div><label>Temporada</label><input name="season" type="number" min="1" max="999" value="${esc(m.season ?? '')}" placeholder="1"></div>
          <div><label>Episodio</label><input name="episode" type="number" min="1" max="9999" value="${esc(m.episode ?? '')}" placeholder="1"></div>
        </div>
        <div class="hint">Si el título ya trae S01E02 o 1x02 se completa solo.</div>
      </div>
      <div data-itype="movie" class="${it.type === 'movie' ? '' : 'hidden'}">
        <label>Año (opcional)</label><input name="year" maxlength="10" value="${esc(m.year ?? '')}" placeholder="Ej: 2025">
      </div>
      <div data-itype="vod" class="${it.type === 'live' ? 'hidden' : ''}">
        <label>Sinopsis / descripción (opcional — se completa sola con TMDB)</label>
        <textarea name="overview" rows="3" maxlength="1200" placeholder="Se busca automáticamente en internet si configuraste TMDB…">${esc(m.overview || '')}</textarea>
        <label>Reparto (opcional, separado por coma)</label>
        <input name="cast" value="${esc(Array.isArray(m.cast) ? m.cast.join(', ') : (m.cast || ''))}" placeholder="Ej: Keanu Reeves, Laurence Fishburne, Carrie-Anne Moss">
      </div>
      <div class="row" style="margin-top:6px">
        <label class="check"><input type="checkbox" name="featured" ${it.featured ? 'checked' : ''}> ★ Destacado en Inicio</label>
        <label class="check"><input type="checkbox" name="hidden" ${it.hidden ? 'checked' : ''}> En mantenimiento (oculto)</label>
      </div>
      ${!it.id ? `<div class="row" style="margin-top:4px;align-items:center">
        <label class="check" style="margin:0"><input type="checkbox" name="skipDuplicates" checked> Omitir si ya existe un canal o título igual</label>
        <button class="btn sm shrink" type="button" id="checkDupBtn">🔍 Verificar si ya existe</button>
      </div>
      <div id="dupCheckMsg" class="hint hidden"></div>
      <label class="check" style="margin-top:6px"><input type="checkbox" name="verifyOnline" checked> 📡 Verificar que esté online antes de agregar</label>` : ''}
      <details style="margin-top:8px"><summary class="small muted" style="cursor:pointer">Opciones avanzadas (TVG ID, orden)</summary>
        <div class="row">
          <div><label>TVG ID (opcional)</label><input name="tvgId" maxlength="120" value="${esc(it.tvg_id || '')}"></div>
          <div><label>Orden (opcional)</label><input name="sortOrder" type="number" value="${it.sort_order !== '' && it.sort_order != null ? it.sort_order : ''}" placeholder="Automático"></div>
        </div>
      </details>
      <button class="btn primary block" type="submit">${it.id ? 'Guardar cambios' : 'Agregar canal'}</button>
    </form>`);

  const form = $('#modalBody form[data-form=item]');
  const prevImg = $('#itemLogoPrev img', form);
  prevImg.addEventListener('error', () => $('#itemLogoPrev', form).classList.add('hidden'));
  form.elements.logoUrl.addEventListener('input', () => updateLogoPreview(form));
  $('#checkOnlineBtn', form)?.addEventListener('click', async () => {
    const url = form.elements.sourceUrl.value.trim();
    const msg = $('#onlineCheckMsg', form);
    const btn = $('#checkOnlineBtn', form);
    if (!url) { msg.textContent = 'Pegá la URL del stream primero.'; msg.className = 'hint'; return; }
    btn.disabled = true;
    msg.textContent = 'Probando conexión con el stream…'; msg.className = 'hint';
    try {
      const r = await POST('/api/owner/catalog/check-online', { sourceUrl: url });
      if (r.online) {
        msg.innerHTML = `<span class="badge ok">✔ Online</span> Respondió HTTP ${r.status} en ${r.latencyMs} ms.`;
      } else {
        msg.innerHTML = `<span class="badge bad">❌ Caído</span> ${esc(r.reason || 'Sin respuesta')}${r.latencyMs ? ` (${r.latencyMs} ms)` : ''}.`;
      }
    } catch (err) {
      msg.innerHTML = `<span class="badge bad">❌ Error</span> ${esc(err.message)}`;
    } finally {
      btn.disabled = false;
    }
  });
  $('#checkDupBtn', form)?.addEventListener('click', async () => {
    const d = formData(form);
    const msg = $('#dupCheckMsg', form);
    if (!d.title && !d.sourceUrl) { msg.textContent = 'Escribí el nombre o la URL primero.'; msg.className = 'hint'; return; }
    msg.textContent = 'Verificando…'; msg.className = 'hint';
    try {
      const qs = new URLSearchParams({
        type: d.type, title: d.title || '', sourceUrl: d.sourceUrl || '',
        ...(d.series ? { series: d.series } : {}), ...(d.season ? { season: d.season } : {}),
        ...(d.episode ? { episode: d.episode } : {}), ...(d.year ? { year: d.year } : {}),
      });
      const r = await GET(`/api/owner/catalog/check-duplicate?${qs}`);
      if (r.exists) {
        msg.innerHTML = `<span class="badge warn">⚠️ Ya existe</span> <b>${esc(r.existing.title)}</b>${r.existing.categoryName ? ` en "${esc(r.existing.categoryName)}"` : ''} (${r.reason === 'url' ? 'misma URL' : 'mismo título'}). Si dejás tildado "Omitir", no se duplicará.`;
      } else {
        msg.innerHTML = '<span class="badge ok">✔ Disponible</span> No está cargado todavía en el sistema.';
      }
    } catch (err) {
      msg.textContent = err.message;
    }
  });
  LIVE.itemForm(form);
  updateLogoPreview(form);
};

LIVE.itemForm = (f) => {
  const d = formData(f);
  const placeholders = { live: 'Ej: ESPN HD', movie: 'Ej: Matrix', series: 'Ej: Mi Serie S01E01' };
  f.elements.title.placeholder = placeholders[d.type] || 'Nombre';
  $$('[data-itype]', f).forEach((x) => {
    const show = x.dataset.itype === 'vod' ? d.type !== 'live' : x.dataset.itype === d.type;
    x.classList.toggle('hidden', !show);
  });
  const sel = $('#itemCatSel', f);
  if (d.type !== f.dataset.curType) {
    f.dataset.curType = d.type;
    const cats = catOptionsHtml(d.type, '');
    sel.innerHTML = cats.html;
    sel.value = cats.val;
  }
  const isNew = sel.value === '__new__';
  $('#itemNewCatWrap', f).classList.toggle('hidden', !isNew);
  f.elements.categoryName.required = isNew;
};

FORM.item = async (d) => {
  const body = {
    type: d.type,
    title: d.title,
    sourceUrl: d.sourceUrl,
    logoUrl: d.logoUrl || null,
    tvgId: d.tvgId || null,
    featured: d.featured,
    hidden: d.hidden,
    ...(!d.id ? { skipDuplicates: Boolean(d.skipDuplicates), verifyOnline: Boolean(d.verifyOnline) } : {}),
  };
  if (d.sortOrder !== '' && d.sortOrder !== undefined) body.sortOrder = Number(d.sortOrder);
  if (d.categoryId && d.categoryId !== '__new__') body.categoryId = d.categoryId;
  else {
    if (!d.categoryName) throw new Error('Escribí un nombre para la categoría nueva');
    body.categoryName = d.categoryName;
  }
  if (d.type === 'series') {
    body.metadata = { overview: d.overview || '', cast: d.cast || '' };
    if (d.series) body.metadata.series = d.series;
    if (d.season) body.metadata.season = Number(d.season);
    if (d.episode) body.metadata.episode = Number(d.episode);
  } else if (d.type === 'movie') {
    body.metadata = { year: d.year || '', overview: d.overview || '', cast: d.cast || '' };
  }
  const saved = d.id
    ? await PATCH(`/api/owner/catalog/items/${d.id}`, body)
    : await POST('/api/owner/catalog/items', body);
  closeModal();
  if (saved.skipped) {
    toast(`Omitido ✔ Ya existe "${saved.existing?.title || d.title}"${saved.existing?.category_name ? ` en "${saved.existing.category_name}"` : ''}`, 'ok');
    return;
  }
  toast(d.id ? 'Canal actualizado ✔' : 'Canal agregado ✔', 'ok');
  const target = buildHash('contenido', { c: saved.category_id });
  if (location.hash !== target) location.hash = target; else render();
};

ACT.deleteItem = async (d) => {
  if (!confirm(`¿Eliminar "${d.title}" definitivamente? Se quita del catálogo, favoritos y progreso.`)) return;
  await DEL(`/api/owner/catalog/items/${d.id}`);
  toast('Canal eliminado ✔', 'ok');
  render();
};

// Acciones en lote extra (mantenimiento, al aire, probar online, eliminar)
function currentBulkTarget() {
  const all = Boolean(window.__selectAllFiltered);
  if (all) {
    const f = window.__contentFilter || {};
    return {
      all: true,
      count: f.total || 0,
      payload: {
        filter: {
          ...(f.categoryId ? { categoryId: f.categoryId } : {}),
          ...(f.type ? { type: f.type } : {}),
          ...(f.search ? { search: f.search } : {}),
          ...(f.status ? { status: f.status } : {}),
        },
      },
    };
  }
  const ids = $$('.item-chk').filter((c) => c.checked).map((c) => c.value);
  return { all: false, count: ids.length, ids, payload: { itemIds: ids } };
}

ACT.bulkStatus = async (d) => {
  const t = currentBulkTarget();
  if (!t.count) { toast('Seleccioná al menos un contenido', 'bad'); return; }
  const hidden = d.hidden === 'true';
  const label = hidden ? 'en mantenimiento (ocultos)' : 'al aire (visibles)';
  if (!confirm(`¿Poner ${plural(t.count, 'contenido', 'contenidos')} ${label}?`)) return;
  const r = await POST('/api/owner/catalog/items/bulk-status', { ...t.payload, hidden });
  toast(`Listo ✔ ${plural(r.updated, 'contenido actualizado', 'contenidos actualizados')}`, 'ok');
  render();
};

ACT.bulkDeleteItems = async () => {
  const t = currentBulkTarget();
  if (!t.count) { toast('Seleccioná al menos un contenido', 'bad'); return; }
  if (!confirm(`¿Eliminar DEFINITIVAMENTE ${plural(t.count, 'contenido', 'contenidos')}? No se puede deshacer.`)) return;
  const r = await POST('/api/owner/catalog/items/bulk-delete', t.payload);
  toast(`Eliminados ✔ ${plural(r.deletedItems, 'contenido', 'contenidos')}`, 'ok');
  render();
};

ACT.bulkCheckOnline = async () => {
  const t = currentBulkTarget();
  if (!t.ids?.length) { toast('Seleccioná canales de la página actual para probar (máx. 50)', 'bad'); return; }
  toast(`Probando ${t.ids.length} streams online…`);
  const r = await POST('/api/owner/catalog/check-online', { itemIds: t.ids.slice(0, 50) });
  const off = (r.results || []).filter((x) => !x.online);
  openModal(`📡 Resultado de prueba (${r.online} online · ${r.offline} caídos)`, `
    <p class="small">Se verificaron <b>${r.checked}</b> contenidos: <span class="badge ok">${r.online} online</span> <span class="badge ${r.offline ? 'bad' : 'ok'}">${r.offline} caídos</span>.</p>
    ${off.length ? `<div class="card" style="margin:10px 0"><h3>Contenidos caídos (${off.length})</h3>
      <ul class="small" style="margin:0;padding-left:18px">${off.map((x) => `<li><b>${esc(x.title)}</b> — <span class="muted">${esc(x.reason || 'Sin respuesta')}</span></li>`).join('')}</ul>
      <div class="actions">
        <button class="btn sm primary" data-act="hideListIds" data-ids="${esc(off.map((x) => x.itemId).join(','))}">⏸️ Poner caídos en mantenimiento</button>
        <button class="btn sm danger" data-act="deleteListIds" data-ids="${esc(off.map((x) => x.itemId).join(','))}">🗑️ Eliminar caídos</button>
      </div></div>` : '<div class="hint">¡Todos los seleccionados respondieron online! ✔</div>'}`);
};
ACT.hideListIds = async (d) => {
  const itemIds = String(d.ids || '').split(',').filter(Boolean);
  if (!itemIds.length) return;
  const r = await POST('/api/owner/catalog/items/bulk-status', { itemIds, hidden: true });
  closeModal(); toast(`Listo ✔ ${plural(r.updated, 'canal puesto', 'canales puestos')} en mantenimiento`, 'ok'); render();
};
ACT.deleteListIds = async (d) => {
  const itemIds = String(d.ids || '').split(',').filter(Boolean);
  if (!itemIds.length || !confirm(`¿Eliminar definitivamente ${itemIds.length} contenidos caídos?`)) return;
  const r = await POST('/api/owner/catalog/items/bulk-delete', { itemIds });
  closeModal(); toast(`Eliminados ✔ ${plural(r.deletedItems, 'contenido', 'contenidos')}`, 'ok'); render();
};

// Limpiador / escáner de caídos sobre catálogo ya cargado
ACT.scanOfflineModal = (d) => {
  const cats = window.__cats || [];
  const activeCat = d.cat ? cats.find((c) => c.id === d.cat) : null;
  const scopes = [
    ['all', 'Todo el catálogo al aire'],
    ['live', '📺 Solo TV en vivo'],
    ['movie', '🎬 Solo Películas'],
    ['series', '🎞️ Solo Series'],
    ...(activeCat ? [[`cat:${activeCat.id}`, `📂 Solo "${activeCat.name}" (${activeCat.items})`]] : []),
  ];
  openModal('🧹 Verificar y limpiar streams caídos', `<form data-form="scanOffline">
    <p class="small muted">Escanea tus canales/películas/series ya cargados en segundo plano usando el motor rápido con progreso en vivo.</p>
    <label>Qué analizar</label>${select('scope', scopes, activeCat ? `cat:${activeCat.id}` : 'live')}
    <label>Qué hacer con los streams caídos</label>${select('action', [
      ['hide', '⏸️ Poner en mantenimiento (ocultar para revisar)'],
      ['delete', '🗑️ Eliminar definitivamente del catálogo'],
      ['report', '📊 Solo diagnosticar (no modificar nada)'],
    ], 'hide')}
    <label>Velocidad del escáner</label>${select('verifySpeed', [['fast', '⚡ Rápido (recomendado)'], ['strict', '🐢 Estricto (1 conexión/servidor)']], 'fast')}
    <label class="check"><input type="checkbox" name="includeHidden"> Incluir también los que ya están en mantenimiento</label>
    <button class="btn primary block" type="submit">🧹 Iniciar escaneo en segundo plano</button>
  </form>`);
};
FORM.scanOffline = async (d) => {
  if (d.action === 'delete' && !confirm('Elegiste ELIMINAR definitivamente los canales que respondan caídos. ¿Confirmás?')) return;
  const body = { action: d.action, verifySpeed: d.verifySpeed || 'fast', includeHidden: Boolean(d.includeHidden) };
  if (d.scope.startsWith('cat:')) body.categoryId = d.scope.slice(4);
  else if (d.scope !== 'all') body.type = d.scope;
  const r = await POST('/api/owner/catalog/scan-offline', body);
  closeModal();
  if (r.job) {
    window.__activeImportJob = r.job;
    window.__lastImportReport = null;
    const host = $('#importJobHost');
    if (host) host.innerHTML = renderImportJobHtml(r.job);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    startImportPoll(r.job.id);
    toast(`Escaneando ${nf(r.job.toCheck)} streams en segundo plano…`, 'ok');
  }
};

// Categorías: abrir, renombrar, fusionar, crear, eliminar
ACT.openCategory = (d) => {
  const target = buildHash('contenido', { c: d.id });
  if (location.hash === target) $('#itemsCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  else location.hash = target;
};
ACT.editCategoryModal = (d) => {
  const c = (window.__cats || []).find((x) => x.id === d.id);
  if (!c) { toast('Categoría no encontrada', 'bad'); return; }
  openModal(`Editar categoría: ${c.name}`, `<form data-form="editCategory">
    <input type="hidden" name="id" value="${c.id}">
    <label>Nombre</label><input name="name" required maxlength="120" value="${esc(c.name)}">
    <label>Orden</label><input name="sortOrder" type="number" value="${c.sort_order}">
    <label class="check"><input type="checkbox" name="hidden" ${c.hidden ? 'checked' : ''}> Ocultar categoría en la app</label>
    <button class="btn primary block" type="submit">Guardar cambios</button>
  </form>`);
};
FORM.editCategory = async (d) => {
  await PATCH(`/api/owner/catalog/categories/${d.id}`, { name: d.name, sortOrder: Number(d.sortOrder) || 0, hidden: Boolean(d.hidden) });
  closeModal(); toast('Categoría actualizada ✔', 'ok'); render();
};
ACT.mergeCategoryModal = (d) => {
  const cats = window.__cats || [];
  const src = cats.find((x) => x.id === d.id);
  const others = cats.filter((x) => x.id !== d.id);
  if (!src || !others.length) { toast('Necesitás al menos otra categoría destino', 'bad'); return; }
  openModal(`Fusionar "${src.name}"`, `<form data-form="mergeCategory">
    <input type="hidden" name="id" value="${src.id}">
    <p class="small muted">Todos los contenidos de <b>${esc(src.name)}</b> (${nf(src.items)}) se moverán a la categoría elegida y <b>${esc(src.name)}</b> se eliminará.</p>
    <label>Categoría destino</label>${select('targetCategoryId', others.map((c) => [c.id, `${c.name} · ${TYPES[c.type]} (${c.items})`]), others[0].id)}
    <button class="btn primary block" type="submit">🔀 Fusionar categorías</button>
  </form>`);
};
FORM.mergeCategory = async (d) => {
  if (!confirm('¿Confirmás fusionar estas categorías?')) return;
  const r = await POST(`/api/owner/catalog/categories/${d.id}/merge`, { targetCategoryId: d.targetCategoryId });
  closeModal(); toast(`Fusionadas ✔ Se movieron ${nf(r.moved)} contenidos a "${r.targetCategoryName}"`, 'ok'); render();
};
ACT.deleteCategory = async (d) => {
  const n = Number(d.items || 0);
  const msg = n > 0
    ? `¿Eliminar la categoría "${d.name}" y sus ${plural(n, 'canal', 'canales')} definitivamente?`
    : `¿Eliminar la categoría vacía "${d.name}"?`;
  if (!confirm(msg)) return;
  const r = await DEL(`/api/owner/catalog/categories/${d.id}`);
  toast(`Categoría eliminada ✔${r.deletedItems ? ` (${plural(r.deletedItems, 'canal borrado', 'canales borrados')})` : ''}`, 'ok');
  const p = parseHash();
  if (p.q.c === d.id) location.hash = '#/contenido'; else render();
};

ACT.clearCatalogModal = (d) => {
  const cats = window.__cats || [];
  const activeCat = d.cat ? cats.find((c) => c.id === d.cat) : null;
  const totalItems = cats.reduce((a, c) => a + Number(c.items || 0), 0);
  const scopes = [
    ['all', `Todo el catálogo (${totalItems} canales · ${cats.length} categorías)`],
    ['live', 'Solo TV en vivo'],
    ['movie', 'Solo Películas'],
    ['series', 'Solo Series'],
    ...(activeCat ? [[`cat:${activeCat.id}`, `Solo la categoría "${activeCat.name}" (${activeCat.items})`]] : []),
  ];
  openModal('🗑️ Eliminar canales en lote', `<form data-form="clearCatalog">
    <p class="small muted">Elegí qué querés borrar. Esta acción <b>no se puede deshacer</b> y también limpia favoritos y progreso de los clientes.</p>
    <label>Qué eliminar</label>${select('scope', scopes, 'all')}
    <label class="check"><input type="checkbox" name="includeCategories" checked> Eliminar también las categorías</label>
    <button class="btn danger block" type="submit">🗑️ Sí, eliminar definitivamente</button>
  </form>`);
};
FORM.clearCatalog = async (d) => {
  const params = new URLSearchParams();
  if (d.scope.startsWith('cat:')) params.set('categoryId', d.scope.slice(4));
  else if (d.scope !== 'all') params.set('type', d.scope);
  if (d.includeCategories) params.set('includeCategories', 'true');
  const label = d.scope === 'all' ? 'TODOS los canales del catálogo' : d.scope.startsWith('cat:') ? 'todos los canales de esta categoría' : `todos los contenidos de tipo ${TYPES[d.scope]}`;
  if (!confirm(`Confirmación final: ¿seguro que querés eliminar ${label}?`)) return;
  const r = await DEL(`/api/owner/catalog/items?${params}`);
  closeModal();
  toast(`Listo ✔ Se eliminaron ${plural(r.deletedItems, 'canal', 'canales')}${r.deletedCategories ? ` y ${plural(r.deletedCategories, 'categoría', 'categorías')}` : ''}`, 'ok');
  if (location.hash !== '#/contenido') location.hash = '#/contenido'; else render();
};

ACT.contentPage = (d) => {
  const p = parseHash();
  location.hash = buildHash('contenido', { ...p.q, p: Number(d.p) > 1 ? d.p : '' });
};
ACT.selectAllFiltered = () => {
  window.__selectAllFiltered = true;
  $$('.item-chk').forEach((c) => { c.checked = true; });
  window.__syncBulk?.();
};
ACT.clearSelection = () => {
  window.__selectAllFiltered = false;
  $$('.item-chk').forEach((c) => { c.checked = false; });
  window.__syncBulk?.();
};

ACT.newCategoryForm = (d) => {
  const defType = ['live', 'movie', 'series'].includes(d.type) ? d.type : 'live';
  openModal('Nueva categoría', `<form data-form="newCategory">
    <label>Sección</label>${seg('type', [['live', '📺 TV en vivo'], ['movie', '🎬 Películas'], ['series', '🎞️ Series']], defType)}
    <label>Nombre de la categoría</label>
    <input name="name" required maxlength="120" placeholder="Ej: Deportes, Terror, Novelas…">
    <label>Orden (opcional)</label>
    <input name="sortOrder" type="number" placeholder="Automático">
    <button class="btn primary block" type="submit">Crear categoría</button>
  </form>`);
};
FORM.newCategory = async (d) => {
  const body = { type: d.type, name: d.name };
  if (d.sortOrder !== '' && d.sortOrder !== undefined) body.sortOrder = Number(d.sortOrder);
  const created = await POST('/api/owner/catalog/categories', body);
  closeModal();
  toast(`Categoría "${created.name}" creada ✔`, 'ok');
  render();
};

ACT.moveItemsModal = (d) => {
  const moveAll = !d.id && Boolean(window.__selectAllFiltered);
  const ids = d.id ? [d.id] : (moveAll ? [] : $$('.item-chk').filter((c) => c.checked).map((c) => c.value));
  const count = moveAll ? (window.__contentFilter?.total || 0) : ids.length;
  if (!count) { toast('Seleccioná al menos un canal', 'bad'); return; }
  const cats = window.__cats || [];
  const item = d.id ? (window.__items || []).find((x) => x.id === d.id) : null;
  const defType = item?.type || window.__contentFilter?.type || 'live';
  const opts = [
    ...cats.map((c) => [c.id, `${c.name} · ${TYPES[c.type]} (${c.items})`]),
    ['__new__', '➕ Crear categoría nueva…'],
  ];
  const defTarget = opts.length > 1 ? opts[0][0] : '__new__';
  openModal(item ? `Mover: ${item.title}` : `Mover ${plural(count, 'contenido', 'contenidos')}`, `<form data-form="moveItems" data-live="moveItems">
    <input type="hidden" name="itemIds" value="${esc(ids.join(','))}">
    <input type="hidden" name="moveAll" value="${moveAll ? '1' : '0'}">
    <p class="small muted">Se ${count === 1 ? 'moverá 1 contenido' : `moverán ${nf(count)} contenidos`} a la categoría elegida (su sección se ajusta automáticamente para mantener TV, Películas y Series separados).</p>
    <label>Categoría destino</label>
    ${select('target', opts, defTarget, 'id="moveCatSel"')}
    <div id="moveNewCatWrap" class="${defTarget === '__new__' ? '' : 'hidden'}">
      <label>Sección de la nueva categoría</label>${seg('type', [['live', '📺 TV en vivo'], ['movie', '🎬 Películas'], ['series', '🎞️ Series']], defType)}
      <label>Nombre de la nueva categoría</label>
      <input name="categoryName" maxlength="120" placeholder="Ej: Deportes, Cine de acción…">
    </div>
    <button class="btn primary block" type="submit">📂 Mover ${count === 1 ? 'contenido' : `${nf(count)} contenidos`}</button>
  </form>`);
  LIVE.moveItems($('#modalBody form[data-form=moveItems]'));
};
LIVE.moveItems = (f) => {
  const isNew = f.elements.target.value === '__new__';
  $('#moveNewCatWrap', f)?.classList.toggle('hidden', !isNew);
  f.elements.categoryName.required = isNew;
};
FORM.moveItems = async (d) => {
  const body = {};
  if (d.moveAll === '1') {
    const f = window.__contentFilter || {};
    body.filter = {
      ...(f.categoryId ? { categoryId: f.categoryId } : {}),
      ...(f.type ? { type: f.type } : {}),
      ...(f.search ? { search: f.search } : {}),
      ...(f.status ? { status: f.status } : {}),
    };
  } else {
    body.itemIds = String(d.itemIds || '').split(',').filter(Boolean);
  }
  if (d.target === '__new__') {
    if (!d.categoryName) throw new Error('Escribí el nombre de la categoría nueva');
    body.categoryName = d.categoryName;
    body.type = d.type;
  } else {
    body.categoryId = d.target;
  }
  const r = await POST('/api/owner/catalog/items/move', body);
  closeModal();
  toast(`Listo ✔ Se movieron ${plural(r.moved, 'canal', 'canales')} a "${r.categoryName}"`, 'ok');
  render();
};

LIVE.importM3U = (f) => {
  const d = formData(f);
  $$('[data-src]', f).forEach((x) => x.classList.toggle('hidden', x.dataset.src !== d.src));
  const sel = $('#importCatSel', f);
  const isAuto = d.defaultType === 'auto';
  if (sel && d.defaultType !== f.dataset.curType) {
    f.dataset.curType = d.defaultType;
    sel.innerHTML = importCatOptionsHtml(d.defaultType);
    sel.value = '__m3u__';
  }
  if (sel) sel.disabled = isAuto;
  $('#importAutoHint', f)?.classList.toggle('hidden', !isAuto);
  const isNew = !isAuto && sel?.value === '__new__';
  $('#importNewCatWrap', f)?.classList.toggle('hidden', !isNew);
  if (f.elements.categoryName) f.elements.categoryName.required = Boolean(isNew);
  $('#m3uVerifyOpts', f)?.classList.toggle('hidden', !d.verifyOnline);
  window.__updateM3UPreview?.();
};
FORM.importM3U = async (d, f) => {
  const isAuto = d.defaultType === 'auto';
  const body = {
    mode: d.mode,
    defaultType: d.defaultType,
    strictType: !isAuto,
    skipDuplicates: Boolean(d.skipDuplicates),
    verifyOnline: Boolean(d.verifyOnline),
    verifyScope: d.verifyScope || 'all',
    verifySpeed: d.verifySpeed || 'fast',
  };
  if (!isAuto && d.importCat === '__new__') {
    if (!d.categoryName) throw new Error('Escribí el nombre de la categoría nueva');
    body.categoryName = d.categoryName;
    body.forceCategory = true;
  } else if (!isAuto && d.importCat && d.importCat !== '__m3u__') {
    body.categoryId = d.importCat;
    body.forceCategory = true;
  }
  if (d.src === 'file') {
    const file = f.elements.file.files[0];
    if (!file) throw new Error('Elegí un archivo');
    if (file.size > 45 * 1024 * 1024) throw new Error('El archivo es muy grande (máx. 45 MB)');
    body.m3uText = await file.text();
  } else if (d.src === 'url') { if (!d.m3uUrl) throw new Error('Poné la URL'); body.m3uUrl = d.m3uUrl; }
  else { if (!d.m3uText) throw new Error('Pegá la lista'); body.m3uText = f.elements.m3uText.value; }
  if (d.mode === 'replace' && !confirm('Modo reemplazar: lo que no venga en esta lista (dentro de la sección importada) queda oculto. ¿Seguir?')) return;
  toast(body.verifyOnline ? 'Verificando enlaces online e importando…' : 'Importando…');
  const r = await POST('/api/owner/catalog/import', body);
  if (r.async && r.job) {
    window.__activeImportJob = r.job;
    window.__lastImportReport = null;
    const host = $('#importJobHost');
    if (host) host.innerHTML = renderImportJobHtml(r.job);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    startImportPoll(r.job.id);
    toast(r.job.toCheck ? `Verificando ${nf(r.job.toCheck)} enlaces online en segundo plano…` : `Importando ${nf(r.job.entries)} entradas en segundo plano…`, 'ok');
    return;
  }
  window.__lastImportReport = (r.offline > 0 || r.onlineChecked > 0 || (r.byType && (r.byType.movie || r.byType.series))) ? r : null;
  toast(`Importado ✔ ${r.entries} entradas: ${r.inserted} nuevas, ${r.updated} actualizadas${r.skipped ? `, ${r.skipped} duplicadas` : ''}${r.offline ? `, ${r.offline} caídas omitidas` : ''}${r.hidden ? `, ${r.hidden} ocultas` : ''}`, 'ok');
  render();
};

LIVE.importXtream = (f) => {
  const d = formData(f);
  $$('[data-xtype]', f).forEach((x) => x.classList.toggle('hidden', x.dataset.xtype !== d.type));
  const sel = $('#xtreamDestCatSel', f);
  if (sel && d.type !== f.dataset.curType) {
    f.dataset.curType = d.type;
    sel.innerHTML = importCatOptionsHtml(d.type);
    sel.value = '__m3u__';
    $('#xtreamCatFilterWrap', f)?.classList.add('hidden');
    const xf = $('#xtreamCatFilter', f);
    if (xf) xf.innerHTML = '<option value="">Todas las categorías de esta sección</option>';
  }
  const isNew = sel?.value === '__new__';
  $('#xtreamNewCatWrap', f)?.classList.toggle('hidden', !isNew);
  if (f.elements.categoryName) f.elements.categoryName.required = Boolean(isNew);
  $('#xtreamVerifyOpts', f)?.classList.toggle('hidden', !d.verifyOnline);
};
FORM.importXtream = async (d) => {
  const body = {
    serverUrl: d.serverUrl,
    username: d.username,
    password: d.password,
    type: d.type,
    liveFormat: d.liveFormat || 'm3u8',
    xtreamCategoryId: d.xtreamCategoryId || null,
    mode: d.mode,
    skipDuplicates: Boolean(d.skipDuplicates),
    verifyOnline: Boolean(d.verifyOnline),
    verifySpeed: d.verifySpeed || 'fast',
  };
  if (d.importCat === '__new__') {
    if (!d.categoryName) throw new Error('Escribí el nombre de la categoría nueva');
    body.categoryName = d.categoryName;
    body.forceCategory = true;
  } else if (d.importCat && d.importCat !== '__m3u__') {
    body.categoryId = d.importCat;
    body.forceCategory = true;
  }
  if (d.mode === 'replace' && !confirm('Modo reemplazar: lo que no venga en esta lista (en esta sección) queda oculto. ¿Seguir?')) return;
  toast(body.verifyOnline ? 'Conectando a Xtream y verificando enlaces online…' : 'Importando lista desde Xtream…');
  const r = await POST('/api/owner/catalog/xtream/import', body);
  if (r.async && r.job) {
    window.__activeImportJob = r.job;
    window.__lastImportReport = null;
    const host = $('#importJobHost');
    if (host) host.innerHTML = renderImportJobHtml(r.job);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    startImportPoll(r.job.id);
    toast(`Procesando ${nf(r.job.toCheck || r.job.entries)} entradas de Xtream en segundo plano…`, 'ok');
    return;
  }
  window.__lastImportReport = (r.offline > 0 || r.onlineChecked > 0) ? r : null;
  toast(`Xtream importado ✔ ${r.entries} entradas: ${r.inserted} nuevas, ${r.updated} actualizadas${r.skipped ? `, ${r.skipped} duplicadas` : ''}${r.offline ? `, ${r.offline} caídas omitidas` : ''}${r.hidden ? `, ${r.hidden} ocultas` : ''}`, 'ok');
  render();
};

ACT.cancelImportJob = async (d) => {
  if (!confirm('¿Cancelar la tarea en curso? Lo que ya se procesó queda aplicado.')) return;
  const job = await POST(`/api/owner/catalog/import-jobs/${d.id}/cancel`);
  window.__activeImportJob = job;
  const host = $('#importJobHost');
  if (host) host.innerHTML = renderImportJobHtml(job);
  toast('Cancelando…');
};
ACT.dismissImportJob = async (d) => {
  await POST(`/api/owner/catalog/import-jobs/${d.id}/dismiss`).catch(() => {});
  window.__activeImportJob = null;
  $('#importJobCard')?.remove();
};
ACT.dismissImportReport = () => { window.__lastImportReport = null; $('#importReport')?.remove(); };
ACT.checkItemOnline = async (d) => {
  toast(`Probando "${d.title}"…`);
  const r = await POST('/api/owner/catalog/check-online', { itemId: d.id });
  if (r.online) toast(`✔ "${d.title}" está ONLINE (HTTP ${r.status} · ${r.latencyMs} ms)`, 'ok');
  else toast(`❌ "${d.title}" está CAÍDO: ${r.reason || 'Sin respuesta'}`, 'bad');
};
ACT.toggleCat = async (d) => { await PATCH(`/api/owner/catalog/categories/${d.id}`, { hidden: d.hidden !== 'true' }); render(); };
ACT.toggleItem = async (d) => { await PATCH(`/api/owner/catalog/items/${d.id}`, { [d.field]: d.val === 'true' }); render(); };
ACT.contentView = (d) => { location.hash = buildHash('contenido', { v: d.v === 'catalogo' ? '' : d.v }); };
ACT.catType = (d) => { location.hash = buildHash('contenido', { v: 'categorias', ct: d.val || '' }); };
ACT.contentType = (d) => { const p = parseHash(); location.hash = buildHash('contenido', { t: d.val || '', s: p.q.s || '', st: p.q.st || '' }); };
ACT.contentStatus = (d) => { const p = parseHash(); location.hash = buildHash('contenido', { ...p.q, st: d.val || '', p: '' }); };
FORM.itemSearch = (d) => { location.hash = buildHash('contenido', { s: d.s, c: d.c, t: d.c ? '' : d.t, st: d.st || '' }); };

// ---------- App y avisos ----------
async function ownerApp(el) {
  const [vers, anns] = await Promise.all([GET('/api/owner/app-versions'), GET('/api/owner/announcements')]);
  el.innerHTML = `<div class="top"><div class="top-titles"><h2>App Android y avisos</h2><p class="top-sub">Publicá avisos en pantalla y gestioná las actualizaciones OTA del APK</p></div></div>
    <div class="split-2">
      <div>
        <form class="card" data-form="announce"><h3>📢 Aviso en pantalla para todos los clientes</h3>
          <label>Mensaje</label><input name="message" required maxlength="300" placeholder="Ej: Hoy a las 3 AM hay mantenimiento de 10 minutos">
          <label>Mostrar hasta (hora de Argentina, opcional)</label><input name="endsAt" type="datetime-local">
          <button class="btn primary block" type="submit">Publicar aviso</button></form>
        <div class="card"><h3>Avisos recientes</h3>${anns.length ? anns.map((a) => `<div class="row" style="padding:8px 0;border-bottom:1px solid var(--line-soft)"><div>${esc(a.message)}<div class="small muted">${fmtDate(a.starts_at)}${a.ends_at ? ' → ' + fmtDate(a.ends_at) : ''}</div></div>
          <button class="btn sm shrink ${a.active ? 'ok' : ''}" data-act="toggleAnn" data-id="${a.id}" data-active="${a.active}">${a.active ? 'Activo' : 'Apagado'}</button></div>`).join('') : '<div class="empty">Sin avisos.</div>'}</div>
      </div>
      <div>
        <form class="card" data-form="appVersion"><h3>📱 Publicar versión nueva del APK</h3>
          <p class="small muted" style="margin:0 0 8px">Las apps consultan la última versión al abrir. Si es obligatoria, no dejan seguir sin actualizar.</p>
          <div class="row"><div><label>Código de versión (número)</label><input name="versionCode" type="number" min="1" required value="${(vers[0]?.version_code || 0) + 1}"></div>
            <div><label>Nombre de versión</label><input name="versionName" required placeholder="1.0.${(vers[0]?.version_code || 0) + 1}"></div></div>
          <label>URL de descarga del APK</label><input name="apkUrl" type="url" required placeholder="https://.../app.apk">
          <label>Novedades</label><input name="notes">
          <label class="check"><input type="checkbox" name="mandatory"> Actualización obligatoria</label>
          <button class="btn primary block" type="submit">Publicar versión</button></form>
        <div class="card"><h3>Versiones publicadas</h3>${vers.length ? `<div class="tablewrap"><table class="list resp"><thead><tr><th>Versión</th><th>Código</th><th>Fecha</th><th></th></tr></thead><tbody>${vers.map((v) => `<tr><td class="main-cell">${esc(v.version_name)}</td><td data-l="Código">${v.version_code}</td><td data-l="Fecha">${fmtDate(v.created_at)}</td><td>${v.mandatory ? '<span class="badge warn">Obligatoria</span>' : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Sin versiones publicadas.</div>'}</div>
      </div>
    </div>`;
}
FORM.announce = async (d, f) => {
  await POST('/api/owner/announcements', { message: d.message, endsAt: d.endsAt ? fromARInput(d.endsAt) : null });
  f.reset(); toast('Aviso publicado ✔', 'ok'); render();
};
ACT.toggleAnn = async (d) => { await PATCH(`/api/owner/announcements/${d.id}`, { active: d.active !== 'true' }); render(); };
FORM.appVersion = async (d) => {
  await POST('/api/owner/app-versions', { versionCode: Number(d.versionCode), versionName: d.versionName, apkUrl: d.apkUrl, notes: d.notes || null, mandatory: d.mandatory });
  toast('Versión publicada ✔', 'ok'); render();
};

ACT.enrichItem = async (d) => {
  toast('Buscando portada, sinopsis y reparto en TMDB…');
  const r = await POST(`/api/owner/catalog/items/${d.id}/enrich`, { force: true });
  if (!r.found) { toast('No se encontró coincidencia en TMDB para ese título', 'bad'); return; }
  toast(`Actualizado ✔${r.tmdb?.year ? ` (${r.tmdb.year})` : ''}${r.tmdb?.cast?.length ? ` · ${r.tmdb.cast.length} actores` : ''}`, 'ok');
  render();
};

ACT.enrichCatalogModal = () => openModal('✨ Portadas y sinopsis automáticas (TMDB)', `<form data-form="enrichCatalog">
  <p class="small muted">Busca gratis en TMDB la portada, sinopsis en español, año, puntuación y reparto de tus películas o series.</p>
  <label>Qué actualizar</label>${seg('type', [['movie', '🎬 Películas'], ['series', '🎞️ Series']], 'movie')}
  <label>Cantidad máxima por tanda</label><input name="limit" type="number" min="1" max="100" value="40">
  <label class="check"><input type="checkbox" name="force"> Reemplazar también las que ya tienen portada y sinopsis</label>
  <div class="hint">Necesitás pegar tu clave gratuita de TMDB en <b>Ajustes</b> (se obtiene gratis en themoviedb.org).</div>
  <button class="btn primary block" type="submit">✨ Buscar y actualizar ahora</button>
</form>`);

FORM.enrichCatalog = async (d) => {
  toast('Actualizando desde TMDB… puede tardar unos segundos');
  const r = await POST('/api/owner/catalog/enrich', { type: d.type, force: d.force, limit: Number(d.limit) || 40 });
  closeModal();
  toast(`Listo ✔ ${r.enriched} actualizados de ${r.checked}${r.notFound ? ` (${r.notFound} sin coincidencia)` : ''}`, 'ok');
  render();
};

// ---------- Ajustes (2 columnas: Marca + TMDB a la izquierda · Ficha WhatsApp + Vista previa a la derecha) ----------
const WA_VARS = ['{marca}', '{plan}', '{usuario}', '{clave}', '{pantallas}', '{vencimiento}', '{apk_url}', '{downloader_code}', '{activar_url}'];
async function ownerSettings(el) {
  const s = S.settings = await GET('/api/owner/settings');
  const defTpl = s.default_whatsapp_template || '';
  const curTpl = (s.whatsapp_template || '').trim() || defTpl;
  const hasTmdb = Boolean((s.tmdb_api_key || '').trim());
  el.innerHTML = `<form data-form="settings">
    <div class="top">
      <div class="top-titles"><h2>Ajustes del sistema</h2><p class="top-sub">Marca, reglas de créditos, integración TMDB gratuita y ficha WhatsApp global</p></div>
      <button class="btn primary shrink" type="submit">💾 Guardar ajustes</button>
    </div>
    <div class="split-2">
      <div>
        <div class="card">
          <h3>🏷️ Marca y reglas generales</h3>
          <label>Nombre de la marca (aparece en la ficha y en las apps)</label>
          <input name="brand_name" required maxlength="60" value="${esc(s.brand_name)}">
          <div class="row">
            <div><label>Días por crédito</label><input name="days_per_credit" type="number" min="1" max="366" value="${s.days_per_credit}"></div>
            <div><label>Demos/día por revendedor</label><input name="default_daily_demo_limit" type="number" min="0" value="${s.default_daily_demo_limit}"></div>
          </div>
          <div class="row">
            <div><label>Duraciones de demo (horas)</label><input name="demo_hours_allowed" value="${esc((s.demo_hours_allowed || []).join(', '))}"></div>
            <div><label>Avisar saldo bajo desde (cr.)</label><input name="low_balance_threshold" type="number" min="0" value="${s.low_balance_threshold ?? 2}"></div>
          </div>
          <div class="row">
            <div><label>Link de descarga del APK</label><input name="apk_download_url" value="${esc(s.apk_download_url || '')}"></div>
            <div><label>Código Downloader</label><input name="downloader_code" value="${esc(s.downloader_code || '')}"></div>
          </div>
          <div class="hint">Pantallas simultáneas: hasta <b>3 pantallas por cliente incluidas sin recargo de créditos</b>.</div>
        </div>

        <div class="card accent">
          <div class="top" style="margin-bottom:8px">
            <h3 style="margin:0">🎬 Portadas y sinopsis (TMDB)</h3>
            <span class="badge ${hasTmdb ? 'ok' : 'warn'}">${hasTmdb ? '● Configurada' : 'Sin configurar'}</span>
          </div>
          <label>Clave gratuita de TMDB (API Key o Token de lectura)</label>
          <input name="tmdb_api_key" id="tmdbKeyInput" autocomplete="off" value="${esc(s.tmdb_api_key || '')}" placeholder="Pegá acá tu API Key o Token de lectura de themoviedb.org">
          <div class="hint">100% gratis en themoviedb.org → Configuración → API. Al guardarla, las películas y series nuevas completan portada, sinopsis y reparto solas (y podés actualizar las viejas desde Contenido → ✨ Portadas TMDB).</div>
        </div>
      </div>

      <div class="card">
        <div class="top" style="margin-bottom:8px">
          <h3 style="margin:0">💬 Ficha WhatsApp global</h3>
          <button class="btn xs shrink" type="button" id="resetWaTpl">↺ Restaurar</button>
        </div>
        <p class="small muted" style="margin:0 0 8px">Aplica automáticamente a todos los revendedores al crear un cliente o ver su ficha. Tocá una variable para insertarla:</p>
        <div class="chips" style="margin-bottom:8px">${WA_VARS.map((v) => `<button type="button" class="btn xs" data-ins-var="${esc(v)}">${esc(v)}</button>`).join('')}</div>
        <textarea name="whatsapp_template" id="waTplInput" rows="9" maxlength="2000">${esc(curTpl)}</textarea>
        <label>Vista previa en tiempo real</label>
        <div class="ficha" id="waPreview"></div>
        <button class="btn primary block" type="submit">💾 Guardar ajustes</button>
      </div>
    </div>
  </form>`;

  const form = $('form[data-form=settings]', el);
  const ta = $('#waTplInput', form);
  const prev = $('#waPreview', form);
  const renderPrev = () => {
    const brand = form.elements.brand_name.value.trim() || 'AstralTV';
    const rawApk = form.elements.apk_download_url.value.trim();
    const apk = !rawApk || /tumarca\.com/i.test(rawApk) ? `${location.origin}/apk/AstralTV.apk` : rawApk;
    const dl = form.elements.downloader_code.value.trim();
    const vars = {
      marca: brand, plan: 'Suscripción mensual', usuario: 'juanperez', clave: 'Ab12Cd34',
      pantallas: '2', vencimiento: '15/01/2027 20:00', apk_url: apk, downloader_code: dl,
      activar_url: `${location.origin}/activar`,
    };
    const tpl = ta.value.trim() || defTpl;
    const lines = [];
    for (const ln of tpl.split(/\r?\n/)) {
      if (ln.includes('{downloader_code}') && !dl) continue;
      lines.push(ln.replace(/\{([a-z_]+)\}/g, (m, k) => (k in vars ? vars[k] : m)));
    }
    prev.textContent = lines.join('\n').trim();
  };
  ['input', 'change'].forEach((ev) => form.addEventListener(ev, renderPrev));
  $$('[data-ins-var]', form).forEach((btn) => btn.addEventListener('click', () => {
    const v = btn.dataset.insVar;
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    ta.value = ta.value.slice(0, start) + v + ta.value.slice(end);
    ta.focus();
    ta.setSelectionRange(start + v.length, start + v.length);
    renderPrev();
  }));
  $('#resetWaTpl', form)?.addEventListener('click', () => { ta.value = defTpl; renderPrev(); });
  renderPrev();
}
FORM.settings = async (d) => {
  const hours = d.demo_hours_allowed.split(/[ ,;]+/).filter(Boolean).map(Number);
  if (!hours.length || hours.some((h) => !Number.isInteger(h) || h < 1 || h > 24)) throw new Error('Duraciones de demo: números enteros de 1 a 24, separados por coma');
  S.settings = await PUT('/api/owner/settings', {
    brand_name: d.brand_name, days_per_credit: Number(d.days_per_credit), default_daily_demo_limit: Number(d.default_daily_demo_limit),
    credit_cost_by_screens: { 1: 1, 2: 1, 3: 1 }, demo_hours_allowed: hours, low_balance_threshold: Number(d.low_balance_threshold),
    apk_download_url: d.apk_download_url, downloader_code: d.downloader_code,
    tmdb_api_key: d.tmdb_api_key || '',
    whatsapp_template: d.whatsapp_template || '',
  });
  syncChromeUser();
  toast('Ajustes guardados ✔', 'ok');
  render();
};

VIEWS.owner = {
  inicio: ownerHome, revendedores: ownerResellers, clientes: viewCustomers, nuevo: viewNew, transferencias: ownerTransfers,
  movimientos: ownerLedger, packs: ownerPacks, contenido: ownerContent, app: ownerApp, ajustes: ownerSettings,
};

boot();
