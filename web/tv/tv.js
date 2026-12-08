/*
 * AstralTV · Web App cliente / modo Smart TV (Etapa 3)
 * - Vinculación con código de 6 dígitos o usuario y clave
 * - Navegación completa con las flechas del control remoto (Samsung Tizen, LG webOS, navegador)
 * - Reproductor HLS (hls.js), MPEG-TS (mpegts.js) o nativo, con latido cada 30 s y tope de pantallas
 * Escrito en ES5 + Promise + XMLHttpRequest para que funcione en navegadores de Smart TV viejos.
 */
(function () {
  'use strict';

  // ================= Utilidades =================
  var LS = (function () {
    try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); return localStorage; } catch (e) {
      var m = {};
      return { getItem: function (k) { return m.hasOwnProperty(k) ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; } };
    }
  })();
  var UA = navigator.userAgent || '';
  var PLATFORM = /Tizen/i.test(UA) ? 'tizen' : /Web0S|webOS|NetCast/i.test(UA) ? 'webos' : /Android/i.test(UA) ? 'android-web' : 'web';
  var IS_TV = PLATFORM === 'tizen' || PLATFORM === 'webos' || /SMART-TV|SmartTV|HbbTV|AFT[A-Z]|Android TV|GoogleTV|CrKey/i.test(UA);
  var DEVICE_NAME = PLATFORM === 'tizen' ? 'Smart TV Samsung' : PLATFORM === 'webos' ? 'Smart TV LG' : IS_TV ? 'Smart TV' :
    /Android|iPhone|iPad/i.test(UA) ? 'Navegador del celular' : 'Navegador web';

  function $(id) { return document.getElementById(id); }
  function noop() {}
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!attrs.hasOwnProperty(k)) continue;
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'click') el.addEventListener('click', v);
        else if (k === 'focus') el._onFocus = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    if (kids !== undefined && kids !== null) append(el, kids);
    return el;
  }
  function append(el, kids) {
    if (!(kids instanceof Array)) kids = [kids];
    for (var i = 0; i < kids.length; i++) {
      var c = kids[i];
      if (c === null || c === undefined || c === false) continue;
      el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    }
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function show(el, on) { if (on === false) el.classList.add('hidden'); else el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden'); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(s) {
    s = Math.max(0, Math.floor(s || 0));
    var hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    return (hh ? hh + ':' + pad2(mm) : String(mm)) + ':' + pad2(ss);
  }
  function fmtDate(iso) {
    var d = new Date(iso);
    return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ' h';
  }
  function norm(s) {
    s = String(s || '').toLowerCase();
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* TVs viejas */ }
    return s;
  }
  function initials(t) {
    var w = String(t || '?').replace(/[^\wÁÉÍÓÚÑáéíóúñ ]/g, ' ').split(/\s+/).filter(Boolean);
    return ((w[0] || '?').charAt(0) + (w[1] ? w[1].charAt(0) : '')).toUpperCase();
  }
  function randomId() {
    var hex = '0123456789abcdef', out = 'tv-', arr = null, i;
    try { arr = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(arr); } catch (e) { arr = null; }
    for (i = 0; i < 16; i++) {
      var b = arr ? arr[i] : Math.floor(Math.random() * 256);
      out += hex.charAt(b >> 4) + hex.charAt(b & 15);
    }
    return out;
  }
  function fingerprint() {
    var v = LS.getItem('astral.fp');
    if (!v) { v = randomId(); LS.setItem('astral.fp', v); }
    return v;
  }
  function img(src, title, cls) {
    var ph = h('div', { class: 'ph', text: initials(title) });
    if (!src) return ph;
    var im = h('img', { src: src, alt: '', loading: 'lazy', class: cls || null });
    im.addEventListener('error', function () { if (im.parentNode) im.parentNode.replaceChild(ph, im); });
    return im;
  }

  // ================= Estado y API =================
  var S = {
    token: LS.getItem('astral.token'), brand: 'AstralTV', me: null, home: null, homeAt: 0,
    cat: {}, catAt: {}, favs: {}, progress: {}, section: 'home', screen: 'boot', live: null,
  };

  function api(method, path, body) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open(method, path, true);
      x.timeout = 25000;
      if (body !== undefined) x.setRequestHeader('Content-Type', 'application/json');
      if (S.token) x.setRequestHeader('Authorization', 'Bearer ' + S.token);
      x.onload = function () {
        var data = null;
        try { data = x.responseText ? JSON.parse(x.responseText) : null; } catch (e) { data = null; }
        if (x.status >= 200 && x.status < 300) return resolve(data);
        var err = new Error((data && data.message) || 'Error del servidor (' + x.status + ')');
        err.status = x.status; err.code = data && data.error; err.data = data;
        if (x.status === 401 && S.token && path.indexOf('/api/device/') !== 0) sessionLost(err.message);
        reject(err);
      };
      x.onerror = x.ontimeout = function () {
        var err = new Error('No hay conexión con el servidor. Revisá Internet y probá de nuevo.');
        err.status = 0; err.code = 'network';
        reject(err);
      };
      x.send(body !== undefined ? JSON.stringify(body) : null);
    });
  }

  function setToken(t) { S.token = t; if (t) LS.setItem('astral.token', t); else LS.removeItem('astral.token'); }

  function sessionLost(msg) {
    if (!S.token) return;
    setToken(null);
    if (P.open) closePlayer(true);
    Modal.close();
    showPair();
    toast(msg || 'La sesión terminó. Activá la TV de nuevo.');
  }

  // ================= Foco y control remoto =================
  var Focus = { cur: null, memory: {} };

  function visible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    return (r.width > 0 || r.height > 0) && el.offsetParent !== null;
  }
  function zoneOf(el) {
    while (el && el !== document.body) { if (el.getAttribute && el.getAttribute('data-zone')) return el; el = el.parentNode; }
    return null;
  }
  function activeLayer() {
    if (Modal.open) return $('modal');
    if (P.open) {
      if (!$('nextUp').classList.contains('hidden')) return $('nextUp');
      return $('osd');
    }
    return $(S.screen);
  }
  function focusables(root) {
    var all = (root || activeLayer()).querySelectorAll('.f'), out = [];
    for (var i = 0; i < all.length; i++) if (visible(all[i]) && !all[i].disabled) out.push(all[i]);
    return out;
  }
  function setFocus(el, opts) {
    if (!el) return;
    opts = opts || {};
    if (Focus.cur && Focus.cur !== el) Focus.cur.classList.remove('focus');
    Focus.cur = el;
    el.classList.add('focus');
    var z = zoneOf(el);
    if (z) Focus.memory[z.getAttribute('data-zone')] = el;
    if (el.tagName === 'INPUT') { try { el.focus(); } catch (e) { /* */ } }
    else if (document.activeElement && document.activeElement.tagName === 'INPUT') { try { document.activeElement.blur(); } catch (e) { /* */ } }
    if (!opts.noScroll) ensureVisible(el);
    if (el._onFocus) el._onFocus(el);
  }
  function focusFirst(root) {
    var list = focusables(root);
    if (list.length) setFocus(list[0]);
    return list[0] || null;
  }
  // Mantiene el elemento con foco dentro de su contenedor con desplazamiento (data-scroll="x|y")
  function ensureVisible(el) {
    var p = el.parentNode, pad = 24;
    while (p && p !== document.body) {
      var ax = p.getAttribute && p.getAttribute('data-scroll');
      if (ax) {
        var pr = p.getBoundingClientRect(), er = el.getBoundingClientRect();
        if (ax.indexOf('y') >= 0) {
          if (er.top < pr.top + pad) p.scrollTop -= (pr.top + pad - er.top);
          else if (er.bottom > pr.bottom - pad) p.scrollTop += (er.bottom - (pr.bottom - pad));
        }
        if (ax.indexOf('x') >= 0) {
          if (er.left < pr.left + pad) p.scrollLeft -= (pr.left + pad - er.left);
          else if (er.right > pr.right - pad) p.scrollLeft += (er.right - (pr.right - pad));
        }
      }
      p = p.parentNode;
    }
  }
  function gap(a1, a2, b1, b2) { return a2 < b1 ? b1 - a2 : b2 < a1 ? a1 - b2 : 0; }

  // Navegación espacial: busca el elemento más cercano en la dirección de la flecha
  function move(dir) {
    var list = focusables(), cur = Focus.cur;
    if (!list.length) return;
    if (!cur || list.indexOf(cur) < 0) { setFocus(list[0]); return; }
    var r = cur.getBoundingClientRect(), best = null, bestScore = Infinity;
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el === cur) continue;
      var b = el.getBoundingClientRect(), ex = b.left + b.width / 2, ey = b.top + b.height / 2, main, cross;
      if (dir === 'left') { if (!(ex < cx - 1 && b.left < r.left)) continue; main = Math.max(0, r.left - b.right); cross = gap(r.top, r.bottom, b.top, b.bottom); }
      else if (dir === 'right') { if (!(ex > cx + 1 && b.right > r.right)) continue; main = Math.max(0, b.left - r.right); cross = gap(r.top, r.bottom, b.top, b.bottom); }
      else if (dir === 'up') { if (!(ey < cy - 1 && b.top < r.top)) continue; main = Math.max(0, r.top - b.bottom); cross = gap(r.left, r.right, b.left, b.right); }
      else { if (!(ey > cy + 1 && b.bottom > r.bottom)) continue; main = Math.max(0, b.top - r.bottom); cross = gap(r.left, r.right, b.left, b.right); }
      var align = (dir === 'left' || dir === 'right') ? Math.abs(ey - cy) : Math.abs(ex - cx);
      var score = main + cross * 4 + align * 0.15;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (!best) return;
    // Al cambiar de zona (por ejemplo del menú al contenido) vuelve al último elemento usado en esa zona
    var zc = zoneOf(cur), zb = zoneOf(best);
    if (zb && zb !== zc) {
      var mem = Focus.memory[zb.getAttribute('data-zone')];
      if (mem && mem !== best && list.indexOf(mem) >= 0 && zb.contains(mem)) {
        var mr = mem.getBoundingClientRect();
        var ok = dir === 'left' ? mr.left < r.left : dir === 'right' ? mr.right > r.right : dir === 'up' ? mr.top < r.top : mr.bottom > r.bottom;
        if (ok) best = mem;
      }
    }
    setFocus(best);
  }

  var KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13 };
  function isBack(k) { return k === 10009 || k === 461 || k === 27 || k === 8 || k === 166; }
  function isChUp(k) { return k === 427 || k === 33; }
  function isChDown(k) { return k === 428 || k === 34; }
  function isPlayPause(k) { return k === 10252 || k === 179 || k === 463; }
  function isPlay(k) { return k === 415 || k === 250; }
  function isPause(k) { return k === 19 || k === 413; }

  // Teclas extra del control Samsung (solo aplica si corre como app Tizen empaquetada)
  try {
    if (window.tizen && tizen.tvinputdevice) {
      tizen.tvinputdevice.registerKeyBatch(['ChannelUp', 'ChannelDown', 'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop',
        '0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
    }
  } catch (e) { /* navegador: no hace falta */ }

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode, t = e.target, inInput = t && t.tagName === 'INPUT';
    if (isBack(k) && !(inInput && k === 8)) { e.preventDefault(); lastBackKey = Date.now(); back(); return; }
    if (P.open && !Modal.open && playerKey(k)) { e.preventDefault(); return; }
    var dir = k === KEY.LEFT ? 'left' : k === KEY.UP ? 'up' : k === KEY.RIGHT ? 'right' : k === KEY.DOWN ? 'down' : null;
    if (dir) {
      if (inInput && (dir === 'left' || dir === 'right')) {
        var pos = t.selectionStart, len = (t.value || '').length;
        if (typeof pos === 'number' && ((dir === 'left' && pos > 0) || (dir === 'right' && pos < len))) return;
      }
      e.preventDefault();
      move(dir);
      if (P.open) osdActivity();
      return;
    }
    if (k === KEY.ENTER) {
      if (inInput) {
        if (!IS_TV) { e.preventDefault(); move('down'); }
        return;
      }
      if (Focus.cur && visible(Focus.cur)) { e.preventDefault(); Focus.cur.click(); if (P.open) osdActivity(); }
      return;
    }
    if (k >= 48 && k <= 57 && !inInput && S.screen === 'main' && S.section === 'live' && !Modal.open) { digit(k - 48); }
  });

  // Puntero (control Magic Remote de LG o mouse): pasar por encima enfoca, clic activa
  document.addEventListener('mousemove', function (e) {
    var el = e.target;
    while (el && el !== document.body && !(el.classList && el.classList.contains('f'))) el = el.parentNode;
    if (el && el !== document.body && el !== Focus.cur && activeLayer().contains(el)) setFocus(el, { noScroll: true });
  });
  document.addEventListener('wheel', function (e) {
    var el = e.target;
    while (el && el !== document.body && !(el.getAttribute && el.getAttribute('data-scroll'))) el = el.parentNode;
    if (el && el !== document.body) {
      if (el.getAttribute('data-scroll').indexOf('y') >= 0) el.scrollTop += e.deltaY; else el.scrollLeft += e.deltaY;
    }
  });

  // Botón "Atrás" del navegador del televisor: lo convertimos en "volver" dentro de la app.
  // Si la misma pulsación ya llegó como tecla, se ignora el popstate que genera el navegador.
  var lastBackKey = 0;
  try {
    history.replaceState({ astral: 0 }, '');
    history.pushState({ astral: 1 }, '');
    window.addEventListener('popstate', function () {
      if (Date.now() - lastBackKey > 500) back();
      try { history.pushState({ astral: 1 }, ''); } catch (e) { /* */ }
    });
  } catch (e) { /* */ }

  function back() {
    if (Modal.open) { if (Modal.dismissable) Modal.close(); return; }
    if (P.open) {
      if (!$('nextUp').classList.contains('hidden')) { cancelNextUp(); closePlayer(); return; }
      if (P.osd) { hideOsd(); return; }
      closePlayer();
      return;
    }
    if (S.screen === 'login') { showPair(); return; }
    if (S.screen !== 'main') return;
    if (popView()) return;
    var z = zoneOf(Focus.cur);
    if (!z || z.getAttribute('data-zone') !== 'nav') { focusNav(); return; }
    if (S.section !== 'home') { goSection('home'); focusNav(); return; }
    exitApp();
  }

  function exitApp() {
    Modal.show({
      title: '¿Salir de ' + S.brand + '?', text: IS_TV && !(window.tizen || window.webOS) ? 'Para salir usá el botón Home o Exit del control.' : '',
      buttons: [
        { label: 'Seguir viendo', primary: true },
        { label: 'Salir', action: function () {
          try { if (window.tizen) { tizen.application.getCurrentApplication().exit(); return; } } catch (e) { /* */ }
          try { if (window.webOS && webOS.platformBack) { webOS.platformBack(); return; } } catch (e) { /* */ }
          try { window.close(); } catch (e) { /* */ }
        } },
      ],
    });
  }

  // ================= Diálogos y avisos =================
  var Modal = {
    open: false, dismissable: true, prevFocus: null, onClose: null,
    show: function (o) {
      Modal.prevFocus = Modal.open ? Modal.prevFocus : Focus.cur;
      Modal.open = true;
      Modal.dismissable = o.dismissable !== false;
      Modal.onClose = o.onClose || null;
      $('mTitle').textContent = o.title || '';
      $('mText').textContent = o.text || '';
      show($('mText'), !!o.text);
      var body = clear($('mBody'));
      if (o.body) append(body, o.body);
      show(body, !!o.body);
      var btns = clear($('mBtns'));
      var list = o.buttons || [{ label: 'Aceptar', primary: true }];
      for (var i = 0; i < list.length; i++) {
        (function (b) {
          btns.appendChild(h('button', { type: 'button', class: 'btn f' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : ''), text: b.label, click: function () {
            if (b.keepOpen) { if (b.action) b.action(); return; }
            Modal.close(true);
            if (b.action) b.action();
          } }));
        })(list[i]);
      }
      show($('modal'));
      var first = o.body ? focusables($('mBody'))[0] : null;
      setFocus(first || focusables($('mBtns'))[0]);
    },
    close: function (fromButton) {
      if (!Modal.open) return;
      Modal.open = false;
      hide($('modal'));
      var cb = Modal.onClose; Modal.onClose = null;
      var pf = Modal.prevFocus; Modal.prevFocus = null;
      if (pf && document.body.contains(pf) && visible(pf)) setFocus(pf, { noScroll: true });
      else if (!P.open || P.osd) focusFirst();
      if (cb && !fromButton) cb();
    },
  };
  // Lista de opciones (audio, subtítulos)
  function choose(title, options, current, onPick) {
    var nodes = [];
    for (var i = 0; i < options.length; i++) {
      (function (o) {
        nodes.push(h('button', { type: 'button', class: 'btn choice f' + (o.value === current ? ' on' : ''), text: o.label, click: function () { Modal.close(true); onPick(o.value); } }));
      })(options[i]);
    }
    Modal.show({ title: title, body: h('div', { 'data-scroll': 'y' }, nodes), buttons: [{ label: 'Cerrar' }] });
  }

  var toastTimer = null;
  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg;
    show(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { hide(t); }, ms || 3500);
  }

  // ================= Pantallas =================
  function showScreen(id) {
    var ids = ['boot', 'pair', 'login', 'main'];
    for (var i = 0; i < ids.length; i++) show($(ids[i]), ids[i] === id);
    S.screen = id;
    if (id !== 'pair') stopPair();
  }
  function applyBrand() {
    var els = document.querySelectorAll('.brand-name');
    for (var i = 0; i < els.length; i++) els[i].textContent = S.brand;
    document.title = S.brand;
  }

  // ---------- Código de 6 dígitos ----------
  var Pair = { poll: null, tick: null, data: null, expiresAt: 0 };
  function stopPair() { clearTimeout(Pair.poll); clearInterval(Pair.tick); Pair.poll = Pair.tick = null; Pair.data = null; }
  function showPair() {
    showScreen('pair');
    $('pairUrl').textContent = location.host + '/activar';
    setFocus($('toLogin'));
    newCode();
  }
  function newCode() {
    clearTimeout(Pair.poll); clearInterval(Pair.tick);
    $('pairCode').textContent = '··· ···';
    $('pairHint').textContent = 'Generando código…';
    api('POST', '/api/device/pair/start', { fingerprint: fingerprint(), name: DEVICE_NAME, platform: PLATFORM }).then(function (d) {
      if (S.screen !== 'pair') return;
      Pair.data = d;
      Pair.expiresAt = Date.now() + d.expiresIn * 1000;
      $('pairCode').textContent = d.display;
      Pair.tick = setInterval(pairTick, 1000);
      pairTick();
      schedulePoll();
    }).catch(function (e) {
      if (S.screen !== 'pair') return;
      $('pairHint').textContent = e.message + ' Reintentando…';
      Pair.poll = setTimeout(newCode, 10000);
    });
  }
  function pairTick() {
    var left = Math.max(0, Math.round((Pair.expiresAt - Date.now()) / 1000));
    $('pairHint').textContent = 'El código se renueva solo en ' + fmtTime(left);
    if (left <= 0) newCode();
  }
  function schedulePoll() {
    Pair.poll = setTimeout(function () {
      var d = Pair.data;
      if (!d || S.screen !== 'pair') return;
      api('GET', '/api/device/pair/poll?code=' + encodeURIComponent(d.code) + '&secret=' + encodeURIComponent(d.pollSecret)).then(function (r) {
        if (S.screen !== 'pair' || Pair.data !== d) return;
        if (r.status === 'activated') { setToken(r.token); stopPair(); toast('¡Listo! Esta TV quedó activada'); enterMain(); }
        else if (r.status === 'expired') newCode();
        else schedulePoll();
      }).catch(function () { if (S.screen === 'pair' && Pair.data === d) schedulePoll(); });
    }, 3000);
  }

  // ---------- Usuario y clave ----------
  function showLogin() {
    showScreen('login');
    hide($('loginErr'));
    setFocus($('lu'));
  }
  function doLogin(e) {
    if (e) e.preventDefault();
    var u = $('lu').value.trim().toLowerCase(), p = $('lp').value;
    if (!u || !p) { $('loginErr').textContent = 'Completá usuario y clave.'; show($('loginErr')); return; }
    $('loginBtn').disabled = true;
    api('POST', '/api/device/login', { username: u, password: p, fingerprint: fingerprint(), name: DEVICE_NAME, platform: PLATFORM }).then(function (r) {
      $('lp').value = '';
      setToken(r.token);
      enterMain();
    }).catch(function (err) {
      $('loginErr').textContent = err.message;
      show($('loginErr'));
    }).then(function () { $('loginBtn').disabled = false; });
  }

  // ================= App principal =================
  var SECTIONS = [
    { id: 'home', label: 'Inicio', ic: '⌂' },
    { id: 'live', label: 'TV en vivo', ic: '📡' },
    { id: 'movie', label: 'Películas', ic: '🎬' },
    { id: 'series', label: 'Series', ic: '🎞' },
    { id: 'account', label: 'Mi cuenta', ic: '👤' },
  ];
  var Stack = [];

  function enterMain() {
    showScreen('boot');
    api('GET', '/api/me').then(function (me) {
      S.me = me;
      showScreen('main');
      buildNav();
      updateExpiry();
      if (!me.access.ok) { blocked(me.access.message); return; }
      goSection('home');
      setFocus(navItem('home'));
    }).catch(function (e) {
      if (e.status === 401 || !S.token) return;
      showScreen('main');
      buildNav();
      Modal.show({ title: 'Sin conexión', text: e.message, dismissable: false, buttons: [{ label: 'Reintentar', primary: true, action: enterMain }] });
    });
  }

  function buildNav() {
    var nav = clear($('nav'));
    nav.appendChild(h('div', { class: 'logo-big' }, [h('img', { src: '/tv/icon.svg', alt: '' }), h('span', { class: 'brand-name', text: S.brand })]));
    for (var i = 0; i < SECTIONS.length; i++) {
      (function (s) {
        nav.appendChild(h('div', { class: 'nav-item f', 'data-sec': s.id, click: function () { goSection(s.id, true); } },
          [h('span', { class: 'ic', text: s.ic }), h('span', { text: s.label })]));
      })(SECTIONS[i]);
    }
  }
  function navItem(id) { return document.querySelector('.nav-item[data-sec="' + id + '"]'); }
  function focusNav() { setFocus(navItem(S.section) || navItem('home')); }

  function goSection(id, focusContent) {
    S.section = id;
    Stack = [];
    var items = document.querySelectorAll('.nav-item');
    for (var i = 0; i < items.length; i++) items[i].classList.toggle('on', items[i].getAttribute('data-sec') === id);
    var c = clear($('content'));
    c.scrollTop = 0;
    delete Focus.memory.content;
    var done = function () { if (focusContent) { var f = focusables(c); if (f.length) setFocus(f[0]); } };
    if (id === 'home') renderHome(c, done);
    else if (id === 'live') renderLive(c, done);
    else if (id === 'movie') renderVod(c, 'movie', done);
    else if (id === 'series') renderVod(c, 'series', done);
    else { renderAccount(c); done(); }
  }

  // Vistas de detalle apiladas: "Atrás" vuelve exactamente a donde estabas
  function pushView(build) {
    var c = $('content');
    var saved = { nodes: [], focus: Focus.cur, scroll: c.scrollTop };
    while (c.firstChild) saved.nodes.push(c.removeChild(c.firstChild));
    Stack.push(saved);
    c.scrollTop = 0;
    build(c);
    focusFirst(c);
  }
  function popView() {
    var s = Stack.pop();
    if (!s) return false;
    var c = clear($('content'));
    for (var i = 0; i < s.nodes.length; i++) c.appendChild(s.nodes[i]);
    c.scrollTop = s.scroll;
    if (s.focus && document.body.contains(s.focus)) setFocus(s.focus); else focusFirst(c);
    return true;
  }

  function header(title) {
    return h('div', { class: 'head' }, [h('h1', { text: title }), h('span', { class: 'chip exp-chip' })]);
  }
  function loading() { return h('div', { class: 'loading' }, h('div', { class: 'spinner' })); }
  function failBox(c, err, retry) {
    if (err.status === 401) return;
    if (err.status === 403) { blocked(err.message); return; }
    clear(c);
    c.appendChild(h('div', { class: 'empty', text: err.message }));
    c.appendChild(h('button', { type: 'button', class: 'btn f', text: 'Reintentar', click: retry }));
    focusFirst(c);
  }

  // ---------- Vencimiento ----------
  function updateExpiry() {
    if (!S.me || !S.me.subscription) return;
    var sub = S.me.subscription, exp = new Date(sub.expiresAt).getTime(), left = exp - Date.now(), text, cls = 'chip exp-chip';
    if (left <= 0) text = sub.isDemo ? 'Demo terminada' : 'Vencida';
    else if (sub.isDemo) { text = 'Demo · quedan ' + fmtTime(Math.floor(left / 1000)); cls += ' demo'; }
    else if (left < 72 * 3600000) { text = 'Vence ' + fmtDate(sub.expiresAt); cls += ' warn'; }
    else text = 'Activa hasta ' + fmtDate(sub.expiresAt);
    var chips = document.querySelectorAll('.exp-chip');
    for (var i = 0; i < chips.length; i++) { chips[i].textContent = text; chips[i].className = cls; }
    if (left <= 0 && S.screen === 'main' && !P.open && !Modal.open) {
      blocked(sub.isDemo ? 'Tu demo terminó. Pedile a tu vendedor que active el mes completo.' : 'Tu suscripción venció. Contactá a tu vendedor para renovar.');
    }
  }
  setInterval(updateExpiry, 1000);

  function blocked(msg) {
    Modal.show({
      title: 'Sin acceso', text: msg, dismissable: false,
      buttons: [
        { label: 'Reintentar', primary: true, action: function () { enterMain(); } },
        { label: 'Cerrar sesión', action: logout },
      ],
    });
  }
  function logout() {
    if (P.open) closePlayer(true);
    setToken(null);
    S.me = null; S.home = null; S.cat = {}; S.catAt = {}; S.favs = {}; S.progress = {}; S.live = null;
    showPair();
  }

  // ---------- Datos ----------
  function loadHome(force) {
    if (!force && S.home && Date.now() - S.homeAt < 60000) return Promise.resolve(S.home);
    return api('GET', '/api/home').then(function (d) {
      S.home = d; S.homeAt = Date.now();
      S.favs = {};
      for (var i = 0; i < d.favorites.length; i++) S.favs[d.favorites[i].id] = true;
      for (var j = 0; j < d.continueWatching.length; j++) {
        var c = d.continueWatching[j];
        S.progress[c.id] = { pos: c.position_s, dur: c.duration_s };
      }
      return d;
    });
  }
  function loadCatalog(type) {
    if (S.cat[type] && Date.now() - S.catAt[type] < 10 * 60000) return Promise.resolve(S.cat[type]);
    return api('GET', '/api/catalog?type=' + type).then(function (cats) {
      S.cat[type] = cats; S.catAt[type] = Date.now();
      if (type === 'live') buildLiveIndex(cats);
      return cats;
    });
  }
  function toggleFav(item) {
    var on = !S.favs[item.id];
    return api(on ? 'PUT' : 'DELETE', '/api/favorites/' + encodeURIComponent(item.id)).then(function () {
      if (on) S.favs[item.id] = true; else delete S.favs[item.id];
      S.homeAt = 0;
      toast(on ? '★ Agregado a favoritos' : 'Quitado de favoritos', 2000);
      return on;
    }).catch(function (e) { toast(e.message); return !on; });
  }

  // ---------- Tarjetas ----------
  function card(item, opts) {
    opts = opts || {};
    var src = item.logo || (item.metadata && item.metadata.poster) || null;
    var thumb = h('div', { class: 'thumb' }, [img(src, item.title)]);
    if (item.type === 'live') thumb.appendChild(h('span', { class: 'badge', text: 'EN VIVO' }));
    var pr = S.progress[item.id];
    if (opts.progress && pr && pr.dur) thumb.appendChild(h('div', { class: 'prog' }, h('i', { style: 'width:' + Math.min(100, Math.round((pr.pos / pr.dur) * 100)) + '%' })));
    var cls = 'card f' + (item.type === 'live' || opts.wide ? ' wide logo' : '');
    return h('div', { class: cls, click: opts.click, focus: opts.focus }, [thumb, h('div', { class: 'title', text: opts.title || item.title })]);
  }
  function rail(title, items, opts) {
    var row = h('div', { class: 'rail-row', 'data-scroll': 'x' });
    for (var i = 0; i < items.length; i++) {
      (function (it, idx) {
        row.appendChild(card(it, { progress: opts && opts.progress, click: function () { openItem(it, items, idx); } }));
      })(items[i], i);
    }
    return h('div', { class: 'rail' }, [h('h2', { text: title }), row]);
  }
  // Abrir algo desde Inicio: canal → reproduce, película → ficha, capítulo → sigue la serie
  function openItem(it, list, idx) {
    if (it.type === 'live') {
      var lives = [];
      for (var i = 0; i < list.length; i++) if (list[i].type === 'live') lives.push(list[i]);
      play(lives, lives.indexOf(it), 'live');
    } else if (it.type === 'movie') openMovie(it);
    else playEpisodeById(it.id);
  }

  // ---------- Inicio ----------
  function renderHome(c, done) {
    c.appendChild(header('Inicio'));
    var body = h('div');
    body.appendChild(loading());
    c.appendChild(body);
    updateExpiry();
    loadHome(true).then(function (d) {
      if (S.section !== 'home' || !document.body.contains(body)) return;
      clear(body);
      for (var a = 0; a < d.announcements.length; a++) body.appendChild(h('div', { class: 'notice', text: '📢 ' + d.announcements[a].message }));
      var any = false;
      if (d.continueWatching.length) { body.appendChild(rail('Continuar viendo', d.continueWatching, { progress: true })); any = true; }
      if (d.featured.length) { body.appendChild(rail('Destacados', d.featured)); any = true; }
      if (d.favorites.length) { body.appendChild(rail('Tus favoritos', d.favorites)); any = true; }
      if (!any) body.appendChild(h('div', { class: 'empty', text: 'Elegí "TV en vivo", "Películas" o "Series" en el menú para empezar a ver.' }));
      done();
    }).catch(function (e) { failBox(body, e, function () { goSection('home', true); }); });
  }

  // ---------- TV en vivo ----------
  function buildLiveIndex(cats) {
    var all = [], groups = [];
    for (var i = 0; i < cats.length; i++) {
      var items = [];
      for (var j = 0; j < cats[i].items.length; j++) {
        var it = cats[i].items[j];
        it.num = all.length + 1;
        it.category = cats[i].name;
        all.push(it); items.push(it);
      }
      groups.push({ id: cats[i].id, name: cats[i].name, items: items });
    }
    S.live = { all: all, groups: groups };
  }
  function liveGroups() {
    var favs = [];
    for (var i = 0; i < S.live.all.length; i++) if (S.favs[S.live.all[i].id]) favs.push(S.live.all[i]);
    var g = [];
    if (favs.length) g.push({ id: '_fav', name: '★ Favoritos', items: favs });
    g.push({ id: '_all', name: 'Todos los canales', items: S.live.all });
    return g.concat(S.live.groups);
  }
  function renderLive(c, done) {
    c.appendChild(header('TV en vivo'));
    var split = h('div', { class: 'split' });
    c.appendChild(split);
    split.appendChild(loading());
    Promise.all([loadCatalog('live'), loadHome(false).catch(noop)]).then(function () {
      if (S.section !== 'live' || !document.body.contains(split)) return;
      clear(split);
      var groups = liveGroups();
      if (!S.live.all.length) { split.appendChild(h('div', { class: 'empty', text: 'Todavía no hay canales cargados.' })); done(); return; }
      var cats = h('div', { class: 'cats', 'data-scroll': 'y', 'data-zone': 'livecats' });
      var pane = h('div', { class: 'pane', 'data-scroll': 'y', 'data-zone': 'livechans' });
      split.appendChild(cats); split.appendChild(pane);
      var timer = null, shown = null;
      function showGroup(g) {
        if (shown === g) return;
        shown = g;
        var cs = cats.querySelectorAll('.cat');
        for (var k = 0; k < cs.length; k++) cs[k].classList.toggle('on', cs[k]._g === g);
        clear(pane); pane.scrollTop = 0;
        delete Focus.memory.livechans;
        var frag = document.createDocumentFragment();
        for (var i = 0; i < g.items.length; i++) frag.appendChild(chanRow(g, i));
        pane.appendChild(frag);
      }
      for (var i = 0; i < groups.length; i++) {
        (function (g) {
          var el = h('div', { class: 'cat f', click: function () { showGroup(g); var f = pane.querySelector('.f'); if (f) setFocus(f); },
            focus: function () { clearTimeout(timer); timer = setTimeout(function () { showGroup(g); }, 160); } },
            [h('span', { text: g.name }), h('span', { class: 'n', text: String(g.items.length) })]);
          el._g = g;
          cats.appendChild(el);
        })(groups[i]);
      }
      showGroup(groups[0]);
      S.liveView = { showGroup: showGroup, groups: groups };
      done();
    }).catch(function (e) { failBox(split, e, function () { goSection('live', true); }); });
  }
  function chanRow(g, i) {
    var it = g.items[i];
    return h('div', { class: 'chan f', click: function () { play(g.items, i, 'live'); } }, [
      h('span', { class: 'num', text: String(it.num) }),
      h('span', { class: 'lg' }, img(it.logo, it.title)),
      h('span', { class: 'nm', text: it.title }),
      S.favs[it.id] ? h('span', { class: 'star', text: '★' }) : null,
    ]);
  }
  // Números del control: elegir canal por número
  var Digits = { buf: '', timer: null };
  function digit(n) {
    if (!S.live) return;
    Digits.buf = (Digits.buf + n).slice(-4);
    showZap(Digits.buf, '');
    clearTimeout(Digits.timer);
    Digits.timer = setTimeout(function () {
      var num = parseInt(Digits.buf, 10);
      Digits.buf = '';
      var it = S.live.all[num - 1];
      if (!it) { showZap(String(num), 'No existe'); return; }
      play(S.live.all, num - 1, 'live');
    }, 1500);
  }

  // ---------- Películas y series ----------
  var CHUNK = 48;
  function renderVod(c, type, done) {
    var isSeries = type === 'series';
    c.appendChild(header(isSeries ? 'Series' : 'Películas'));
    var split = h('div', { class: 'split' });
    c.appendChild(split);
    split.appendChild(loading());
    Promise.all([loadCatalog(type), loadHome(false).catch(noop)]).then(function (res) {
      if (S.section !== type || !document.body.contains(split)) return;
      var catsData = res[0];
      clear(split);
      var all = [], groups = [];
      for (var i = 0; i < catsData.length; i++) {
        var list = isSeries ? (catsData[i].series || []) : catsData[i].items;
        for (var j = 0; j < list.length; j++) all.push(list[j]);
        groups.push({ name: catsData[i].name, items: list });
      }
      if (!all.length) { split.appendChild(h('div', { class: 'empty', text: isSeries ? 'Todavía no hay series cargadas.' : 'Todavía no hay películas cargadas.' })); done(); return; }
      groups.unshift({ name: 'Todas', items: all });
      var cats = h('div', { class: 'cats', 'data-scroll': 'y', 'data-zone': type + 'cats' });
      var pane = h('div', { class: 'pane', 'data-scroll': 'y', 'data-zone': type + 'grid' });
      var search = h('input', { class: 'search f', type: 'text', placeholder: '🔍 Buscar ' + (isSeries ? 'series' : 'películas'), spellcheck: 'false' });
      var grid = h('div', { class: 'grid' });
      pane.appendChild(search); pane.appendChild(grid);
      split.appendChild(cats); split.appendChild(pane);
      var current = null, timer = null, rendered = 0;
      function more() {
        var frag = document.createDocumentFragment(), end = Math.min(current.length, rendered + CHUNK);
        for (var k = rendered; k < end; k++) frag.appendChild(vodCard(current, k));
        rendered = end;
        grid.appendChild(frag);
      }
      function vodCard(list, k) {
        var it = list[k];
        return card(it, {
          progress: !isSeries,
          click: function () { if (isSeries) openSeries(it); else openMovie(it); },
          focus: function () { if (k >= rendered - 12 && rendered < list.length) more(); },
        });
      }
      function showList(list) {
        current = list; rendered = 0;
        clear(grid); pane.scrollTop = 0;
        delete Focus.memory[type + 'grid'];
        if (!list.length) { grid.appendChild(h('div', { class: 'empty', text: 'No hay resultados.' })); return; }
        more();
      }
      for (var g = 0; g < groups.length; g++) {
        (function (gr) {
          var el = h('div', { class: 'cat f', click: function () { search.value = ''; showList(gr.items); mark(el); var f = grid.querySelector('.f'); if (f) setFocus(f); },
            focus: function () { clearTimeout(timer); timer = setTimeout(function () { if (search.value) return; showList(gr.items); mark(el); }, 200); } },
            [h('span', { text: gr.name }), h('span', { class: 'n', text: String(gr.items.length) })]);
          cats.appendChild(el);
        })(groups[g]);
      }
      function mark(el) { var cs = cats.querySelectorAll('.cat'); for (var q = 0; q < cs.length; q++) cs[q].classList.toggle('on', cs[q] === el); }
      var st = null;
      search.addEventListener('input', function () {
        clearTimeout(st);
        st = setTimeout(function () {
          var term = norm(search.value.trim());
          if (!term) { showList(all); return; }
          var out = [];
          for (var q = 0; q < all.length && out.length < 300; q++) if (norm(all[q].title).indexOf(term) >= 0) out.push(all[q]);
          showList(out);
        }, 300);
      });
      mark(cats.firstChild);
      showList(all);
      done();
    }).catch(function (e) { failBox(split, e, function () { goSection(type, true); }); });
  }

  function poster(src, title) { return h('div', { class: 'poster' }, h('div', { class: 'thumb' }, img(src, title))); }

  function openMovie(it) {
    loadHome(false).catch(noop).then(function () {
      pushView(function (c) {
        var pr = S.progress[it.id];
        var resume = pr && pr.pos > 30 && (!pr.dur || pr.pos < pr.dur * 0.95) ? pr.pos : 0;
        var meta = [];
        if (it.metadata && it.metadata.year) meta.push(it.metadata.year);
        if (pr && pr.dur) meta.push(Math.round(pr.dur / 60) + ' min');
        var favBtn = h('button', { type: 'button', class: 'btn f', text: S.favs[it.id] ? '★ En favoritos' : '☆ Favorito', click: function () {
          toggleFav(it).then(function (on) { favBtn.textContent = on ? '★ En favoritos' : '☆ Favorito'; });
        } });
        var btns = h('div', { class: 'row' }, [
          h('button', { type: 'button', class: 'btn primary f', text: resume ? '▶ Continuar desde ' + fmtTime(resume) : '▶ Ver ahora', click: function () { play([it], 0, 'movie', resume); } }),
          resume ? h('button', { type: 'button', class: 'btn f', text: '↺ Desde el principio', click: function () { play([it], 0, 'movie', 0); } }) : null,
          favBtn,
        ]);
        c.appendChild(h('div', { class: 'detail' }, [
          poster(it.logo || (it.metadata && it.metadata.poster), it.title),
          h('div', { class: 'info' }, [h('h1', { text: it.title }), h('div', { class: 'meta', text: meta.join(' · ') || 'Película' }), btns]),
        ]));
      });
    });
  }

  function flatEpisodes(series) {
    var out = [];
    for (var s = 0; s < series.seasons.length; s++) {
      var se = series.seasons[s];
      for (var e = 0; e < se.episodes.length; e++) {
        var ep = se.episodes[e];
        out.push({ id: ep.id, type: 'series', title: ep.title, logo: series.logo, seriesTitle: series.title, season: se.season, episode: ep.episode });
      }
    }
    return out;
  }
  function epLabel(ep) { return 'T' + ep.season + (ep.episode !== null && ep.episode !== undefined ? ' · E' + ep.episode : ''); }

  function openSeries(series) {
    loadHome(false).catch(noop).then(function () {
      pushView(function (c) {
        var eps = flatEpisodes(series);
        // Capítulo para "continuar": el más reciente de "Continuar viendo" que sea de esta serie
        var cont = null, cw = (S.home && S.home.continueWatching) || [];
        for (var i = 0; i < cw.length && !cont; i++) for (var j = 0; j < eps.length; j++) if (eps[j].id === cw[i].id) { cont = j; break; }
        var seasonsRow = h('div', { class: 'seasons' });
        var list = h('div', { class: 'eps', 'data-scroll': 'y', 'data-zone': 'eps' });
        var shown = null;
        function showSeason(n) {
          if (shown === n) return;
          shown = n;
          var bs = seasonsRow.querySelectorAll('.season');
          for (var b = 0; b < bs.length; b++) bs[b].classList.toggle('on', bs[b]._n === n);
          clear(list); list.scrollTop = 0;
          delete Focus.memory.eps;
          for (var k = 0; k < eps.length; k++) {
            if (eps[k].season !== n) continue;
            (function (idx) {
              var ep = eps[idx], pr = S.progress[ep.id];
              list.appendChild(h('div', { class: 'ep f', click: function () { var p2 = S.progress[ep.id]; play(eps, idx, 'episode', p2 && p2.dur && p2.pos < p2.dur * 0.95 ? p2.pos : 0); } }, [
                h('span', { class: 'en', text: ep.episode !== null && ep.episode !== undefined ? 'E' + ep.episode : '' }),
                h('span', { class: 'et', text: ep.title }),
                pr && pr.dur ? h('span', { class: 'ew', text: pr.pos >= pr.dur * 0.95 ? '✓ Visto' : Math.round((pr.pos / pr.dur) * 100) + '%' }) : null,
              ]));
            })(k);
          }
        }
        for (var s = 0; s < series.seasons.length; s++) {
          (function (n) {
            var b = h('button', { type: 'button', class: 'btn season f', text: 'Temporada ' + n, click: function () { showSeason(n); var f = list.querySelector('.f'); if (f) setFocus(f); }, focus: function () { showSeason(n); } });
            b._n = n;
            seasonsRow.appendChild(b);
          })(series.seasons[s].season);
        }
        var top = h('div', { class: 'row' });
        if (cont !== null) {
          var ce = eps[cont], cp = S.progress[ce.id];
          top.appendChild(h('button', { type: 'button', class: 'btn primary f', text: '▶ Continuar ' + epLabel(ce), click: function () { play(eps, cont, 'episode', cp && cp.pos < (cp.dur || Infinity) * 0.95 ? cp.pos : 0); } }));
        }
        top.appendChild(h('button', { type: 'button', class: 'btn' + (cont === null ? ' primary' : '') + ' f', text: '▶ Ver desde el capítulo 1', click: function () { play(eps, 0, 'episode', 0); } }));
        c.appendChild(h('div', { class: 'detail' }, [
          poster(series.logo, series.title),
          h('div', { class: 'info' }, [
            h('h1', { text: series.title }),
            h('div', { class: 'meta', text: series.seasons.length + ' temporada' + (series.seasons.length > 1 ? 's' : '') + ' · ' + eps.length + ' capítulos' }),
            top, seasonsRow, list,
          ]),
        ]));
        showSeason(cont !== null ? eps[cont].season : series.seasons[0].season);
      });
    });
  }

  // Capítulo abierto desde Inicio: busca su serie para poder pasar al siguiente
  function playEpisodeById(id) {
    var pr = S.progress[id];
    var resume = pr && pr.dur && pr.pos < pr.dur * 0.95 ? pr.pos : 0;
    loadCatalog('series').then(function (cats) {
      for (var i = 0; i < cats.length; i++) {
        var ss = cats[i].series || [];
        for (var j = 0; j < ss.length; j++) {
          var eps = flatEpisodes(ss[j]);
          for (var k = 0; k < eps.length; k++) if (eps[k].id === id) { play(eps, k, 'episode', resume); return; }
        }
      }
      toast('Ese capítulo ya no está disponible');
    }).catch(function (e) { toast(e.message); });
  }

  // ---------- Mi cuenta ----------
  function renderAccount(c) {
    c.appendChild(header('Mi cuenta'));
    var me = S.me || {}, sub = me.subscription || {};
    var kv = h('dl', { class: 'kv' });
    function row(k, v) { kv.appendChild(h('dt', { text: k })); kv.appendChild(h('dd', { text: v })); }
    row('Usuario', me.username || '—');
    row('Plan', sub.isDemo ? 'Demo de ' + sub.demoHours + ' h' : 'Suscripción mensual');
    row('Vence', sub.expiresAt ? fmtDate(sub.expiresAt) : '—');
    row('Pantallas simultáneas', String(sub.maxScreens || 1));
    row('Este equipo', DEVICE_NAME);
    c.appendChild(kv);
    c.appendChild(h('div', { class: 'row' }, [
      h('button', { type: 'button', class: 'btn f', text: '↻ Actualizar', click: function () {
        api('GET', '/api/me').then(function (m) { S.me = m; goSection('account', true); toast('Datos actualizados', 2000); }).catch(function (e) { toast(e.message); });
      } }),
      h('button', { type: 'button', class: 'btn danger f', text: 'Cerrar sesión en esta TV', click: function () {
        Modal.show({ title: 'Cerrar sesión', text: 'Vas a tener que activar esta TV de nuevo con el código de 6 dígitos.', buttons: [
          { label: 'Cancelar', primary: true }, { label: 'Cerrar sesión', danger: true, action: logout }] });
      } }),
    ]));
    updateExpiry();
  }

  // ================= Reproductor =================
  var P = {
    open: false, list: [], index: 0, kind: 'live', item: null, resume: 0, seq: 0,
    hls: null, mp: null, hbTimer: null, hbEvery: 30, osd: false, osdTimer: null,
    zapTimer: null, zapTarget: null, nextTimer: null, nextCount: 0, retried: false, triedNative: false, prevFocus: null,
  };
  var video = $('video');
  // Registro corto de eventos del reproductor (para diagnosticar desde la consola: AstralTV.player.trace)
  P.trace = [];
  function trace(msg) { P.trace.push(Math.round(performance.now()) + ' ' + msg); if (P.trace.length > 40) P.trace.shift(); }
  ['loadedmetadata', 'canplay', 'playing', 'waiting', 'stalled', 'error', 'ended'].forEach(function (ev) { video.addEventListener(ev, function () { trace('video ' + ev); }); });

  function play(list, index, kind, resume) {
    if (!list || !list.length || index < 0) return;
    if (!P.open) {
      P.prevFocus = Focus.cur;
      P.open = true;
      show($('player'));
      if (Focus.cur) Focus.cur.classList.remove('focus');
    }
    P.list = list; P.index = index; P.kind = kind; P.item = list[index]; P.resume = resume || 0;
    P.retried = false;
    startItem();
  }

  function startItem() {
    var seq = ++P.seq, it = P.item;
    stopEngines();
    hide($('pMsg')); hide($('nextUp'));
    show($('pSpinner'));
    fillOsd();
    if (P.kind === 'live') showZap(String(it.num || ''), it.title);
    api('POST', '/api/play', { itemId: it.id }).then(function (r) {
      if (seq !== P.seq || !P.open) return;
      P.hbEvery = r.heartbeatEverySeconds || 30;
      P.triedNative = false;
      load(r.streamUrl, r.format, seq);
      startHeartbeat();
    }).catch(function (e) {
      if (seq !== P.seq || !P.open) return;
      hide($('pSpinner'));
      if (e.status === 401) return;
      if (e.status === 403) { closePlayer(true); blocked(e.message); return; }
      playerMsg(e.message + (P.kind === 'live' ? '\n\n↑ ↓ para cambiar de canal · Atrás para salir' : ''));
    });
  }

  function hasNativeHls() { try { return !!video.canPlayType('application/vnd.apple.mpegurl'); } catch (e) { return false; } }

  // Elige el motor: en Smart TV con HLS nativo se usa el del televisor (no depende de CORS); si no, hls.js / mpegts.js
  function load(url, format, seq) {
    var Hls = window.Hls, mpegts = window.mpegts;
    var preferNative = IS_TV && hasNativeHls();
    if ((format === 'hls' || format === 'unknown') && Hls && Hls.isSupported() && !preferNative) {
      var hls = new Hls({ enableWorker: true, backBufferLength: 30, maxBufferLength: 30, maxMaxBufferLength: 60, maxBufferSize: 30 * 1000 * 1000, renderTextTracksNatively: true });
      P.hls = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, function () { trace('manifest'); if (seq === P.seq) startPlayback(); });
      hls.on(Hls.Events.FRAG_BUFFERED, function () { trace('frag'); });
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, fillOsd);
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, fillOsd);
      var mediaRecovered = false;
      hls.on(Hls.Events.ERROR, function (ev, d) {
        trace('error ' + (d && d.details) + (d && d.fatal ? ' (fatal)' : ''));
        if (!d || !d.fatal || seq !== P.seq) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR && !mediaRecovered) { mediaRecovered = true; hls.recoverMediaError(); return; }
        engineFailed(url, format, seq, d.response && d.response.code);
      });
      hls.loadSource(url);
      hls.attachMedia(video);
      return;
    }
    if (format === 'mpegts' && mpegts && mpegts.getFeatureList && mpegts.getFeatureList().mseLivePlayback && !preferNative) {
      var mp = mpegts.createPlayer({ type: 'mpegts', isLive: P.kind === 'live', url: url }, { enableWorker: false, lazyLoad: false, liveBufferLatencyChasing: P.kind === 'live' });
      P.mp = mp;
      mp.on(mpegts.Events.ERROR, function (type, detail, info) {
        if (seq !== P.seq) return;
        engineFailed(url, format, seq, info && info.code);
      });
      mp.attachMediaElement(video);
      mp.load();
      startPlayback();
      return;
    }
    nativeLoad(url, seq);
  }
  function nativeLoad(url, seq) {
    P.triedNative = true;
    video.src = url;
    try { video.load(); } catch (e) { /* */ }
    startPlayback();
  }
  // Si el motor JS falla: un reintento con enlace nuevo (por si venció el ticket) y después el reproductor del navegador
  function engineFailed(url, format, seq, httpCode) {
    stopEngines();
    if ((httpCode === 410 || httpCode === 409) && !P.retried) { P.retried = true; startItem(); return; }
    if (!P.triedNative) { nativeLoad(url, seq); return; }
    playbackError();
  }
  function playbackError() {
    hide($('pSpinner'));
    stopHeartbeat(true);
    playerMsg('No se pudo reproducir este contenido. Probá de nuevo en unos minutos' + (P.kind === 'live' ? ' o cambiá de canal (↑ ↓).' : '.'));
  }
  function startPlayback() {
    video.muted = false;
    var p = null;
    try { p = video.play(); } catch (e) { p = null; }
    if (p && p.catch) p.catch(function (err) {
      if (err && err.name === 'NotAllowedError') { video.muted = true; video.play().catch(noop); toast('Sin sonido: tocá OK y elegí ▶ para activarlo'); }
    });
  }
  function stopEngines() {
    if (P.hls) { try { P.hls.destroy(); } catch (e) { /* */ } P.hls = null; }
    if (P.mp) { try { P.mp.pause(); P.mp.unload(); P.mp.detachMediaElement(); P.mp.destroy(); } catch (e) { /* */ } P.mp = null; }
    try { video.pause(); } catch (e) { /* */ }
    video.removeAttribute('src');
    try { video.load(); } catch (e) { /* */ }
  }

  video.addEventListener('loadedmetadata', function () {
    if (P.resume > 5 && P.kind !== 'live' && isFinite(video.duration) && P.resume < video.duration - 10) {
      try { video.currentTime = P.resume; } catch (e) { /* */ }
    }
    P.resume = 0;
    fillOsd();
  });
  video.addEventListener('playing', function () { hide($('pSpinner')); hide($('pMsg')); });
  video.addEventListener('waiting', function () { if (P.open) show($('pSpinner')); });
  video.addEventListener('timeupdate', updateBar);
  video.addEventListener('pause', fillOsdButtons);
  video.addEventListener('play', fillOsdButtons);
  video.addEventListener('error', function () {
    if (!P.open || P.hls || P.mp || !video.getAttribute('src')) return;
    playbackError();
  });
  video.addEventListener('ended', function () {
    if (!P.open) return;
    sendHeartbeat();
    if (P.kind === 'episode' && P.index < P.list.length - 1) startNextUp();
    else if (P.kind !== 'live') closePlayer();
  });

  // ---------- Latido cada 30 s (tope de pantallas y vencimiento) ----------
  function startHeartbeat() {
    clearInterval(P.hbTimer);
    P.hbTimer = setInterval(sendHeartbeat, P.hbEvery * 1000);
  }
  function stopHeartbeat(release) {
    clearInterval(P.hbTimer); P.hbTimer = null;
    if (release) api('POST', '/api/stop', {}).catch(noop);
  }
  function sendHeartbeat() {
    if (!P.open || !P.item) return;
    var body = { itemId: P.item.id };
    if (P.kind !== 'live' && isFinite(video.currentTime) && video.currentTime > 0) {
      body.positionS = Math.floor(video.currentTime);
      if (isFinite(video.duration) && video.duration > 0) body.durationS = Math.floor(video.duration);
      S.progress[P.item.id] = { pos: body.positionS, dur: body.durationS || null };
      S.homeAt = 0;
    }
    api('POST', '/api/heartbeat', body).then(function (r) {
      if (r && r.ok === false && P.open) {
        stopEngines();
        stopHeartbeat(false);
        if (r.code === 'expired' || r.code === 'account_disabled' || r.code === 'reseller_suspended') { closePlayer(true); blocked(r.message); }
        else playerMsg(r.message);
      }
    }).catch(noop);
  }

  function closePlayer(silent) {
    if (!P.open) return;
    if (!silent) sendHeartbeat();
    P.seq++;
    cancelNextUp();
    clearTimeout(P.zapTimer);
    stopEngines();
    stopHeartbeat(true);
    P.open = false; P.osd = false;
    hide($('osd')); hide($('zap')); hide($('pMsg')); hide($('pSpinner'));
    hide($('player'));
    var pf = P.prevFocus; P.prevFocus = null;
    if (pf && document.body.contains(pf) && visible(pf)) setFocus(pf); else if (S.screen === 'main') focusFirst($('content'));
  }

  function playerMsg(text) {
    $('pMsg').textContent = text;
    show($('pMsg'));
  }

  // ---------- Cambio de canal ----------
  function showZap(num, name) {
    $('zapNum').textContent = num;
    $('zapName').textContent = name || '';
    show($('zap'));
    clearTimeout(showZap.t);
    showZap.t = setTimeout(function () { hide($('zap')); }, 3000);
  }
  function zap(delta) {
    if (P.kind !== 'live' || P.list.length < 2) return;
    var base = P.zapTarget === null ? P.index : P.zapTarget;
    var n = (base + delta + P.list.length) % P.list.length;
    P.zapTarget = n;
    var it = P.list[n];
    showZap(String(it.num || n + 1), it.title);
    clearTimeout(P.zapTimer);
    // Espera 400 ms por si siguen apretando, así no se abre un stream por cada canal salteado
    P.zapTimer = setTimeout(function () {
      P.index = P.zapTarget; P.zapTarget = null;
      P.item = P.list[P.index]; P.resume = 0; P.retried = false;
      startItem();
    }, 400);
  }

  // ---------- Controles en pantalla ----------
  function showOsd() {
    P.osd = true;
    fillOsd();
    show($('osd'));
    var b = $('osdBtns').querySelector('.primary') || $('osdBtns').querySelector('.f');
    if (b) setFocus(b);
    osdActivity();
  }
  function hideOsd() {
    P.osd = false;
    clearTimeout(P.osdTimer);
    hide($('osd'));
    if (Focus.cur) Focus.cur.classList.remove('focus');
  }
  function osdActivity() {
    if (!P.osd) return;
    clearTimeout(P.osdTimer);
    P.osdTimer = setTimeout(function () { if (!Modal.open && !video.paused) hideOsd(); }, 6000);
  }
  function updateBar() {
    if (!P.open || P.kind === 'live') return;
    var d = video.duration, t = video.currentTime;
    if (isFinite(d) && d > 0) {
      $('osdFill').style.width = Math.min(100, (t / d) * 100) + '%';
      $('osdTime').textContent = fmtTime(t) + ' / ' + fmtTime(d);
    }
  }
  function audioTracks() {
    var out = [], i;
    if (P.hls && P.hls.audioTracks) {
      for (i = 0; i < P.hls.audioTracks.length; i++) { var a = P.hls.audioTracks[i]; out.push({ value: i, label: a.name || a.lang || 'Audio ' + (i + 1) }); }
      return { list: out, current: P.hls.audioTrack };
    }
    var cur = -1;
    if (video.audioTracks) for (i = 0; i < video.audioTracks.length; i++) { var t = video.audioTracks[i]; out.push({ value: i, label: t.label || t.language || 'Audio ' + (i + 1) }); if (t.enabled) cur = i; }
    return { list: out, current: cur };
  }
  function subtitleTracks() {
    var out = [{ value: -1, label: 'Sin subtítulos' }], i;
    if (P.hls && P.hls.subtitleTracks) {
      for (i = 0; i < P.hls.subtitleTracks.length; i++) { var s = P.hls.subtitleTracks[i]; out.push({ value: i, label: s.name || s.lang || 'Subtítulo ' + (i + 1) }); }
      return { list: out, current: P.hls.subtitleTrack };
    }
    var cur = -1, tt = video.textTracks || [];
    for (i = 0; i < tt.length; i++) {
      if (tt[i].kind !== 'subtitles' && tt[i].kind !== 'captions') continue;
      out.push({ value: i, label: tt[i].label || tt[i].language || 'Subtítulo ' + (i + 1) });
      if (tt[i].mode === 'showing') cur = i;
    }
    return { list: out, current: cur };
  }
  function pickAudio(i) {
    if (P.hls) P.hls.audioTrack = i;
    else if (video.audioTracks) for (var k = 0; k < video.audioTracks.length; k++) video.audioTracks[k].enabled = k === i;
    fillOsd();
  }
  function pickSubtitle(i) {
    if (P.hls) { P.hls.subtitleDisplay = i >= 0; P.hls.subtitleTrack = i; }
    else { var tt = video.textTracks || []; for (var k = 0; k < tt.length; k++) tt[k].mode = k === i ? 'showing' : 'disabled'; }
    fillOsd();
  }

  function fillOsd() {
    var it = P.item;
    if (!it) return;
    if (P.kind === 'live') {
      $('osdTitle').textContent = (it.num ? it.num + '  ' : '') + it.title;
      $('osdSub').textContent = (it.category || '') + (P.list.length > 1 ? '  ·  ↑ ↓ cambiar canal' : '');
      hide($('osdBar'));
      $('osdTime').textContent = '';
      append(clear($('osdTime')), h('span', { class: 'live-badge', text: 'EN VIVO' }));
    } else {
      $('osdTitle').textContent = P.kind === 'episode' ? it.seriesTitle : it.title;
      $('osdSub').textContent = P.kind === 'episode' ? epLabel(it) + '  ·  ' + it.title : '';
      show($('osdBar'));
      updateBar();
    }
    fillOsdButtons();
  }
  function fillOsdButtons() {
    if (!P.open || !P.item) return;
    var box = $('osdBtns'), focusedLabel = Focus.cur && box.contains(Focus.cur) ? Focus.cur.getAttribute('data-k') : null;
    clear(box);
    function btn(key, label, fn, primary) {
      box.appendChild(h('button', { type: 'button', 'data-k': key, class: 'btn f' + (primary ? ' primary' : ''), text: label, click: function () { fn(); osdActivity(); } }));
    }
    if (P.kind === 'live') {
      if (P.list.length > 1) btn('prev', '▲ Canal anterior', function () { zap(-1); });
      btn('pp', video.paused ? '▶ Reanudar' : '⏸ Pausa', togglePause, true);
      if (P.list.length > 1) btn('next', '▼ Canal siguiente', function () { zap(1); });
    } else {
      btn('rw', '⏪ 10 s', function () { seek(-10); });
      btn('pp', video.paused ? '▶ Reanudar' : '⏸ Pausa', togglePause, true);
      btn('ff', '10 s ⏩', function () { seek(10); });
      if (P.kind === 'episode' && P.index < P.list.length - 1) btn('nx', '⏭ Siguiente capítulo', function () { playNext(); });
    }
    var au = audioTracks();
    if (au.list.length > 1) btn('au', '🔊 Audio', function () { choose('Idioma de audio', au.list, au.current, pickAudio); });
    var su = subtitleTracks();
    if (su.list.length > 1) btn('su', '💬 Subtítulos', function () { choose('Subtítulos', su.list, su.current, pickSubtitle); });
    if (P.kind !== 'episode') {
      var it = P.item;
      btn('fav', S.favs[it.id] ? '★ Favorito' : '☆ Favorito', function () { toggleFav(it).then(function () { fillOsdButtons(); }); });
    }
    if (P.osd) {
      var again = focusedLabel ? box.querySelector('[data-k="' + focusedLabel + '"]') : null;
      if (again) setFocus(again, { noScroll: true });
    }
  }
  function togglePause() {
    if (video.paused) { video.muted = false; var p = video.play(); if (p && p.catch) p.catch(noop); } else video.pause();
  }
  function seek(s) {
    if (P.kind === 'live' || !isFinite(video.duration)) return;
    try { video.currentTime = Math.max(0, Math.min(video.duration - 1, video.currentTime + s)); } catch (e) { /* */ }
    updateBar();
  }

  // Teclas cuando el reproductor está abierto y los controles están ocultos
  function playerKey(k) {
    if (!$('nextUp').classList.contains('hidden')) return false;
    if (isPlayPause(k)) { togglePause(); return true; }
    if (isPlay(k)) { if (video.paused) togglePause(); return true; }
    if (isPause(k)) { if (!video.paused) video.pause(); return true; }
    if (P.kind === 'live' && (isChUp(k) || isChDown(k))) { zap(isChUp(k) ? 1 : -1); return true; }
    if (P.kind === 'live' && k >= 48 && k <= 57) { liveDigit(k - 48); return true; }
    if (P.osd) return false;
    if (P.kind === 'live') {
      if (k === KEY.UP) { zap(-1); return true; }
      if (k === KEY.DOWN) { zap(1); return true; }
      if (k === KEY.ENTER || k === KEY.LEFT || k === KEY.RIGHT) { showOsd(); return true; }
    } else {
      if (k === KEY.LEFT) { seek(-10); flashOsd(); return true; }
      if (k === KEY.RIGHT) { seek(10); flashOsd(); return true; }
      if (k === KEY.ENTER || k === KEY.UP || k === KEY.DOWN) { showOsd(); return true; }
    }
    return true; // el resto de las teclas no hace nada con los controles ocultos
  }
  function flashOsd() { if (!P.osd) showOsd(); else osdActivity(); }
  function liveDigit(n) {
    if (!S.live) return;
    Digits.buf = (Digits.buf + n).slice(-4);
    showZap(Digits.buf, '');
    clearTimeout(Digits.timer);
    Digits.timer = setTimeout(function () {
      var num = parseInt(Digits.buf, 10);
      Digits.buf = '';
      var idx = num - 1;
      if (!S.live.all[idx]) { showZap(String(num), 'No existe'); return; }
      P.list = S.live.all; P.index = idx; P.item = S.live.all[idx]; P.zapTarget = null; P.retried = false;
      startItem();
    }, 1500);
  }

  // ---------- Siguiente capítulo automático ----------
  function startNextUp() {
    var nx = P.list[P.index + 1];
    hideOsd();
    $('nxTitle').textContent = epLabel(nx) + ' · ' + nx.title;
    P.nextCount = 10;
    $('nxCount').textContent = '10';
    show($('nextUp'));
    setFocus($('nxNow'));
    clearInterval(P.nextTimer);
    P.nextTimer = setInterval(function () {
      P.nextCount--;
      $('nxCount').textContent = String(P.nextCount);
      if (P.nextCount <= 0) playNext();
    }, 1000);
  }
  function cancelNextUp() { clearInterval(P.nextTimer); P.nextTimer = null; hide($('nextUp')); }
  function playNext() {
    cancelNextUp();
    if (P.index >= P.list.length - 1) return;
    var nx = P.list[P.index + 1], pr = S.progress[nx.id];
    play(P.list, P.index + 1, P.kind, pr && pr.dur && pr.pos < pr.dur * 0.95 ? pr.pos : 0);
  }

  // ================= Arranque =================
  $('toLogin').addEventListener('click', showLogin);
  $('toPair').addEventListener('click', showPair);
  $('loginForm').addEventListener('submit', doLogin);
  $('nxNow').addEventListener('click', playNext);
  $('nxCancel').addEventListener('click', function () { cancelNextUp(); closePlayer(); });

  api('GET', '/api/brand').then(function (b) { if (b && b.name) { S.brand = b.name; applyBrand(); } }).catch(noop);
  applyBrand();
  if (S.token) enterMain(); else showPair();

  // Para pruebas automáticas
  window.AstralTV = { state: S, player: P, version: '1.0.0' };
})();
