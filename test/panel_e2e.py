# Prueba del panel en navegador (Playwright). SOLO contra una base de prueba: crea rev_juan, ana_demo, packs, etc.
# pip install playwright && python3 -m playwright install chromium
# OWNER_USER=dueno OWNER_PASS='...' python3 test/panel_e2e.py
import json, os, re, socket, sys, threading, time, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect
B=os.environ.get('BASE_URL','http://127.0.0.1:8090'); OUT=os.environ.get('SHOTS_DIR','/tmp/panel-shots'); os.makedirs(OUT, exist_ok=True)
errors=[]; steps=[]

def redis_get(key):
    u = urllib.parse.urlparse(os.environ.get('REDIS_URL', 'redis://127.0.0.1:6379'))
    host = u.hostname or '127.0.0.1'; port = u.port or 6379
    with socket.create_connection((host, port), timeout=3) as s:
        bkey = key.encode()
        s.sendall(b'*2\r\n$3\r\nGET\r\n$' + str(len(bkey)).encode() + b'\r\n' + bkey + b'\r\n')
        data = s.recv(1024).decode('utf-8', 'replace')
    lines = data.split('\r\n')
    return lines[1] if len(lines) >= 2 and lines[0].startswith('$') and lines[0] != '$-1' else ''

def wait_captcha(pg, prev_id=''):
    end = time.time() + 8
    while time.time() < end:
        try:
            cid = pg.input_value('#captchaId')
            src = pg.get_attribute('#captchaImg', 'src') or ''
            if cid and cid != prev_id and src.startswith('data:image/svg+xml;base64,'):
                ans = redis_get('captcha:' + cid)
                if ans: return cid, ans
        except Exception:
            pass
        time.sleep(0.1)
    raise AssertionError(f'CAPTCHA no cargó (id={pg.input_value("#captchaId") if pg.query_selector("#captchaId") else None!r})')

class MockStreamHandler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_HEAD(self):
        u = urllib.parse.urlparse(self.path)
        if u.path == '/movie/ok.mp4':
            self.send_response(200); self.send_header('Content-Type', 'video/mp4'); self.send_header('Content-Length', '512'); self.end_headers(); return
        self.send_response(405); self.end_headers()
    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(u.query)
        if u.path in ('/live/ok.m3u8', '/live/xuser/xpass/101.m3u8'):
            body = b'#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:6.0,\nseg.ts\n'
            self.send_response(200); self.send_header('Content-Type', 'application/vnd.apple.mpegurl'); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body); return
        if u.path in ('/live/dead.m3u8', '/live/xuser/xpass/102.m3u8'):
            self.send_response(404); self.end_headers(); self.wfile.write(b'Not found'); return
        if u.path == '/movie/ok.mp4':
            body = b'\x47' * 512
            self.send_response(206 if self.headers.get('Range') else 200); self.send_header('Content-Type', 'video/mp4'); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body); return
        if u.path == '/player_api.php':
            user = (qs.get('username') or [''])[0]; pw = (qs.get('password') or [''])[0]; act = (qs.get('action') or [''])[0]
            if user != 'xuser' or pw != 'xpass':
                body = json.dumps({'user_info': {'auth': 0}}).encode()
            elif not act:
                body = json.dumps({'user_info': {'auth': 1, 'status': 'Active', 'exp_date': str(int(time.time()) + 86400*30), 'max_connections': '2'}}).encode()
            elif act == 'get_live_categories':
                body = json.dumps([{'category_id': '10', 'category_name': 'Xtream Deportes'}]).encode()
            elif act == 'get_live_streams':
                body = json.dumps([
                    {'stream_id': 101, 'name': 'ESPN Xtream HD', 'stream_icon': '', 'epg_channel_id': 'espn', 'category_id': '10'},
                    {'stream_id': 102, 'name': 'Canal Caido Xtream', 'stream_icon': '', 'epg_channel_id': '', 'category_id': '10'},
                ]).encode()
            else:
                body = b'[]'
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body); return
        self.send_response(404); self.end_headers()

mock_srv = ThreadingHTTPServer(('127.0.0.1', 0), MockStreamHandler)
MOCK_URL = f'http://127.0.0.1:{mock_srv.server_address[1]}'
threading.Thread(target=mock_srv.serve_forever, daemon=True).start()

def ok(m): steps.append('✔ '+m); print('✔', m, flush=True)
def api(method, path, body=None, token=None):
    req=urllib.request.Request(B+path, method=method, data=json.dumps(body).encode() if body is not None else None,
        headers={**({'content-type':'application/json'} if body is not None else {}), **({'authorization':'Bearer '+token} if token else {})})
    try:
        with urllib.request.urlopen(req) as r: return json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e: return {'_status': e.code, **json.loads(e.read() or b'{}')}
def hook(pg):
    def on_console(m):
        if m.type != 'error': return
        if any(code in m.text for code in ('status of 400', 'status of 401', 'status of 422')): return
        errors.append(f'console {m.type}: {m.text}')
    pg.on('console', on_console)
    pg.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    pg.on('dialog', lambda d: d.accept(d.default_value if d.type=='prompt' else None))
from playwright.sync_api import Page
_orig_click=Page.click
def _click(self, sel, **kw):
    try: self.evaluate("()=>{const t=document.querySelector('#toast'); if(t){t.className='hidden'; t.textContent='';}}")
    except Exception: pass
    return _orig_click(self, sel, **kw)
Page.click=_click
def wait_text(pg, sel, sub='', timeout=10):
    end=time.time()+timeout
    while time.time()<end:
        try:
            t=pg.inner_text(sel, timeout=1000)
            if t and sub in t: return t
        except Exception: pass
        time.sleep(0.15)
    raise AssertionError(f'timeout esperando {sub!r} en {sel}: {pg.inner_text(sel) if pg.query_selector(sel) else None}')
def toast(pg):
    t=wait_text(pg,'#toast'); print('   toast:', t); return t
def nav_to(pg, href):
    # En PC la barra lateral arranca oculta: abrir con #menuToggleBtn y verificar que se cierra sola al navegar
    if pg.is_visible('#menuToggleBtn'):
        if not pg.evaluate("document.querySelector('#app').classList.contains('side-open')"):
            pg.click('#menuToggleBtn')
            pg.wait_for_selector('#app.side-open')
    pg.click(f'nav a[href="{href}"]')
    if pg.is_visible('#menuToggleBtn'):
        pg.wait_for_selector('#app:not(.side-open)')
        time.sleep(0.26)

with sync_playwright() as p:
    br=p.chromium.launch()
    # ---------- OWNER (escritorio) ----------
    ctx=br.new_context(viewport={'width':1280,'height':860}, locale='es-AR', timezone_id='America/Argentina/Buenos_Aires'); pg=ctx.new_page(); hook(pg)
    pg.goto(B+'/'); pg.wait_for_selector('#login:not(.hidden)')
    assert pg.get_attribute('#login form', 'autocomplete') == 'off', 'login form debe tener autocomplete=off'
    assert pg.get_attribute('#lp', 'autocomplete') == 'new-password', 'password debe evitar autologin'
    cid1, ans1 = wait_captcha(pg)
    pg.screenshot(path=f'{OUT}/owner-login-captcha.png')
    pg.fill('#lu',os.environ.get('OWNER_USER','dueno')); pg.fill('#lp','mal'); pg.fill('#captchaInput','00000'); pg.click('#login button[type=submit]')
    assert 'verificación' in toast(pg).lower(), pg.inner_text('#toast')
    cid2, ans2 = wait_captcha(pg, prev_id=cid1)
    ok('CAPTCHA: rechaza código incorrecto y regenera imagen automáticamente')
    pg.fill('#lp','mal'); pg.fill('#captchaInput', ans2); pg.click('#login button[type=submit]'); assert 'incorrect' in toast(pg).lower() or 'usuario' in pg.inner_text('#toast').lower(), pg.inner_text('#toast'); ok('Login con clave mala muestra error: '+pg.inner_text('#toast'))
    cid3, ans3 = wait_captcha(pg, prev_id=cid2)
    pg.fill('#lp',os.environ.get('OWNER_PASS','ClaveSegura2026')); pg.fill('#captchaInput', ans3); pg.click('#login button[type=submit]'); pg.wait_for_selector('#app:not(.hidden)'); pg.wait_for_selector('text=clientes mensuales activos'); ok('Owner entra con CAPTCHA válido y ve el Inicio')
    # Verificar barra lateral ocultable en PC (arranca oculta, abre con ☰ Menú, cierra con Esc)
    assert not pg.evaluate("document.querySelector('#app').classList.contains('side-open')"), 'En PC la barra lateral debe arrancar oculta'
    pg.click('#menuToggleBtn'); pg.wait_for_selector('#app.side-open')
    pg.screenshot(path=f'{OUT}/owner-sidebar-abierta.png')
    pg.keyboard.press('Escape'); pg.wait_for_selector('#app:not(.side-open)')
    ok('Rediseño PC: barra lateral oculta por defecto, se abre con Menú y cierra con Esc')
    # Verificar que NO guarda token en localStorage y que una pestaña nueva exige login
    assert pg.evaluate("localStorage.getItem('panel.token')") is None, 'No debe guardar token en localStorage'
    tab2 = ctx.new_page(); hook(tab2); tab2.goto(B+'/panel/'); tab2.wait_for_selector('#login:not(.hidden)'); tab2.close()
    ok('Seguridad sesión: sin token en localStorage y pestaña nueva pide credenciales')
    # Paleta oficial (#000000 / #8A2BFF / #FFFFFF) y cambio Oscuro ↔ Claro
    dark_bg = pg.evaluate("getComputedStyle(document.body).backgroundColor")
    assert dark_bg == 'rgb(0, 0, 0)', f'esperado fondo negro en modo oscuro, dio {dark_bg}'
    pg.screenshot(path=f'{OUT}/owner-etapa8-oscuro.png')
    pg.click('.topbar button[data-act=toggleTheme]')
    light_bg = pg.evaluate("getComputedStyle(document.body).backgroundColor")
    assert light_bg == 'rgb(255, 255, 255)', f'esperado fondo blanco en modo claro, dio {light_bg}'
    pg.screenshot(path=f'{OUT}/owner-etapa8-claro.png')
    pg.click('.topbar button[data-act=toggleTheme]')
    assert pg.evaluate("getComputedStyle(document.body).backgroundColor") == 'rgb(0, 0, 0)'
    ok('Paleta violeta/negro/blanco y cambio Oscuro ↔ Claro verificados')
    # Ajustes (rediseño 2 columnas con Marca + TMDB + Ficha WhatsApp)
    nav_to(pg, '#/ajustes'); pg.wait_for_selector('form[data-form=settings]')
    assert pg.locator('input[name=c3]').count() == 0, 'no debe haber recargo por pantallas'
    pg.wait_for_selector('#tmdbKeyInput')
    pg.fill('input[name=brand_name]','MiTV')
    pg.fill('#waTplInput', '⭐ BIENVENIDO A {marca} ({plan})\nUsuario: {usuario}\nClave: {clave}\nPantallas: {pantallas}\nVence: {vencimiento}\nApp: {apk_url}')
    assert '⭐ BIENVENIDO A MiTV' in pg.inner_text('#waPreview'), pg.inner_text('#waPreview')
    pg.screenshot(path=f'{OUT}/owner-etapa4-ajustes.png')
    pg.locator('form[data-form=settings] button[type=submit]').first.click(); assert 'guardados' in toast(pg); assert pg.inner_text('#brandName')=='MiTV'; ok('Ajustes guardados (rediseño 2 columnas, marca MiTV, TMDB visible, plantilla WhatsApp)')
    # Packs (tarjetas de precios)
    nav_to(pg, '#/packs'); pg.wait_for_selector('text=Nuevo pack')
    for name,tier,cr,price in [('Pack Inicial','Inicial',10,30000),('Pack Plata','Plata',30,75000),('Pack Oro','Oro',100,200000)]:
        pg.click('button[data-act=packForm]'); pg.fill('input[name=name]',name); pg.fill('input[name=tier]',tier); pg.fill('input[name=credits]',str(cr)); pg.fill('input[name=priceArs]',str(price)); pg.click('form[data-form=pack] button[type=submit]'); toast(pg); pg.wait_for_selector(f'.pack-card:has-text("{name}")')
    pg.screenshot(path=f'{OUT}/owner-packs.png')
    ok('3 packs creados en tarjetas visuales')
    # Revendedor
    nav_to(pg, '#/revendedores'); pg.click('text=Nuevo revendedor')
    pg.fill('form[data-form=newReseller] input[name=username]','rev_juan'); pg.fill('form[data-form=newReseller] input[name=password]','JuanClave2026'); pg.fill('form[data-form=newReseller] input[name=displayName]','Juan'); pg.fill('form[data-form=newReseller] input[name=initialCredits]','5')
    pg.click('form[data-form=newReseller] button[type=submit]'); pg.wait_for_selector('text=Revendedor creado'); assert 'Saldo inicial: 5' in pg.inner_text('#fichaText'); ok('Revendedor rev_juan creado con 5 créditos')
    pg.click('button[data-act=closeModal]'); pg.click('td:has-text("rev_juan")'); pg.wait_for_selector('form[data-form=credits]')
    pg.fill('form[data-form=credits] input[name=amount]','15'); pg.fill('form[data-form=credits] input[name=note]','Transferencia BBVA #1234'); pg.click('form[data-form=credits] button[type=submit]'); t=toast(pg); assert 'Saldo nuevo: 20' in t, t; ok('Carga manual de 15 créditos → saldo 20')
    pg.click('button[data-act=closeModal]')
    pg.screenshot(path=f'{OUT}/owner-revendedores.png')
    # ---------- CONTENIDO: separación automática M3U mixto + vista previa + catálogo + categorías + limpiador caídos ----------
    nav_to(pg, '#/contenido'); pg.wait_for_selector('.content-kpis'); pg.wait_for_selector('.subnav')
    pg.click('.subnav button[data-act=contentView][data-v=importar]'); pg.wait_for_selector('form[data-form=importM3U]')
    pg.click('form[data-form=importM3U] .seg span:has-text("Pegar texto")')
    pg.uncheck('form[data-form=importM3U] input[name=verifyOnline]')
    # Modo Automático por defecto: separa Noticias/Deportes/Cine 24/7 en TV, Película .mp4 en Películas y S01E01 en Series
    m3u_mix = (
        '#EXTM3U\n'
        '#EXTINF:-1 group-title="Noticias",Canal Noticias FAST\nhttps://example.com/live/noticias.m3u8\n'
        '#EXTINF:-1 group-title="Deportes",Deportes FAST\nhttps://example.com/live/deportes.m3u8\n'
        '#EXTINF:-1 group-title="Cine 24/7",HBO Cine 24/7\nhttps://example.com/live/hbo247.m3u8\n'
        '#EXTINF:-1 group-title="Cine",Película propia\nhttps://example.com/vod/peli.mp4\n'
        '#EXTINF:-1 group-title="Series",Dark S01E01\nhttps://example.com/vod/dark1.mp4\n'
    )
    pg.fill('textarea[name=m3uText]', m3u_mix)
    wait_text(pg, '#m3uPreviewBox', '3 TV en vivo')
    pv_txt = pg.inner_text('#m3uPreviewBox')
    assert '1 Películas' in pv_txt and '1 episodios de Series' in pv_txt, pv_txt
    pg.screenshot(path=f'{OUT}/owner-m3u-preview.png')
    pg.click('form[data-form=importM3U] button[type=submit]'); wait_text(pg,'#toast','Importado')
    ok('M3U mixto en modo Automático: vista previa y separación TV(3 incl. 24/7) / Películas(1) / Series(1) OK')
    # Verificar en Catálogo cada sección separada + filtros de estado + renombrar categoría
    pg.click('.kpi-card[data-act=contentType][data-val=movie]'); pg.wait_for_selector('td:has-text("Película propia")')
    assert 'HBO Cine 24/7' not in pg.inner_text('#itemsCard'), 'Cine 24/7 debe quedar en TV, no en Películas'
    pg.click('.kpi-card[data-act=contentType][data-val=series]'); pg.wait_for_selector('td:has-text("Dark S01E01")')
    pg.click('.subnav button[data-act=contentView][data-v=categorias]'); pg.wait_for_selector('td a:text-is("Noticias")')
    pg.click('tr:has(a:text-is("Noticias")) button[data-act=editCategoryModal]'); pg.wait_for_selector('form[data-form=editCategory]')
    pg.fill('form[data-form=editCategory] input[name=name]', 'Noticias AR')
    pg.click('form[data-form=editCategory] button[type=submit]'); wait_text(pg, '#toast', 'Categoría actualizada')
    pg.wait_for_selector('td a:text-is("Noticias AR")'); ok('Categoría renombrada desde la pestaña Categorías')
    pg.click('td a:text-is("Noticias AR")'); pg.wait_for_selector('text=Canal Noticias FAST')
    pg.click('button[data-act=toggleItem][data-field=hidden]'); pg.wait_for_selector('text=En mantenimiento')
    pg.click('.status-pills button[data-val=hidden]'); pg.wait_for_selector('td:has-text("Canal Noticias FAST")'); ok('Filtro rápido "En mantenimiento" verificado')
    # Agregar canal individual + probar verificador online (caído bloqueado, online agregado) + duplicado + editar + eliminar
    pg.click('.top button[data-act=itemForm]'); pg.wait_for_selector('form[data-form=item]')
    pg.fill('form[data-form=item] input[name=title]', 'Canal Música HD')
    pg.fill('form[data-form=item] input[name=sourceUrl]', f'{MOCK_URL}/live/dead.m3u8')
    pg.select_option('form[data-form=item] select[name=categoryId]', '__new__')
    pg.fill('form[data-form=item] input[name=categoryName]', 'Música')
    pg.click('#checkOnlineBtn'); wait_text(pg, '#onlineCheckMsg', 'Caído')
    pg.click('form[data-form=item] button[type=submit]'); wait_text(pg, '#toast', 'no está online')
    pg.fill('form[data-form=item] input[name=sourceUrl]', f'{MOCK_URL}/live/ok.m3u8')
    pg.click('#checkOnlineBtn'); wait_text(pg, '#onlineCheckMsg', 'Online')
    pg.click('#checkDupBtn'); wait_text(pg, '#dupCheckMsg', 'Disponible')
    pg.click('form[data-form=item] button[type=submit]'); wait_text(pg, '#toast', 'Canal agregado')
    pg.wait_for_selector('td:has-text("Canal Música HD")'); ok('Verificador online bloqueó stream caído y agregó canal online')
    pg.click('button[data-act=checkItemOnline][data-title="Canal Música HD"]'); wait_text(pg, '#toast', 'ONLINE')
    pg.click('button[data-act=itemForm][title="Editar canal"]'); pg.wait_for_selector('form[data-form=item]')
    pg.fill('form[data-form=item] input[name=title]', 'Canal Música 4K')
    pg.click('form[data-form=item] button[type=submit]'); wait_text(pg, '#toast', 'Canal actualizado')
    pg.click('button[data-act=deleteItem][data-title="Canal Música 4K"]'); wait_text(pg, '#toast', 'Canal eliminado')
    pg.click('.subnav button[data-act=contentView][data-v=categorias]'); pg.wait_for_selector('#catsCard')
    pg.click('tr:has(a:text-is("Música")) button[data-act=deleteCategory]'); wait_text(pg, '#toast', 'Categoría eliminada')
    # Crear categoría manual + importar M3U forzado en TV en vivo con verificador online (omite 1 caído) + mover en lote + bulk maintenance
    pg.click('button[data-act=newCategoryForm]'); pg.wait_for_selector('form[data-form=newCategory]')
    pg.fill('form[data-form=newCategory] input[name=name]', 'TV Favoritos')
    pg.click('form[data-form=newCategory] button[type=submit]'); wait_text(pg, '#toast', 'creada')
    pg.click('.subnav button[data-act=contentView][data-v=importar]'); pg.wait_for_selector('form[data-form=importM3U]')
    pg.click('form[data-form=importM3U] .seg span:has-text("Pegar texto")')
    pg.select_option('form[data-form=importM3U] select[name=defaultType]', 'live')
    pg.select_option('form[data-form=importM3U] select[name=importCat]', '__new__')
    pg.fill('form[data-form=importM3U] input[name=categoryName]', 'Cine 24hs TV')
    pg.fill('textarea[name=m3uText]', f'#EXTM3U\n#EXTINF:-1,Cine Accion TV\n{MOCK_URL}/movie/ok.mp4\n#EXTINF:-1,Cine Comedia TV\n{MOCK_URL}/live/ok.m3u8\n#EXTINF:-1,Canal Caido M3U\n{MOCK_URL}/live/dead.m3u8\n')
    pg.click('form[data-form=importM3U] button[type=submit]'); wait_text(pg, '#toast', '1 caídas omitidas')
    pg.wait_for_selector('#importReport'); assert 'Canal Caido M3U' in pg.inner_text('#importReport'); ok('M3U forzado en TV con verificador online insertó 2 y omitió 1 caído')
    # Importar Xtream Codes
    pg.fill('#xtreamForm input[name=serverUrl]', MOCK_URL)
    pg.fill('#xtreamForm input[name=username]', 'xuser')
    pg.fill('#xtreamForm input[name=password]', 'xpass')
    pg.click('#xtreamInspectBtn'); wait_text(pg, '#xtreamInfoMsg', 'Conectado')
    pg.wait_for_selector('#xtreamCatFilterWrap:not(.hidden)')
    pg.screenshot(path=f'{OUT}/owner-contenido-importar.png')
    pg.click('#xtreamForm button[type=submit]'); wait_text(pg, '#toast', 'Xtream importado')
    # Importación grande (>40) en segundo plano con nuevo motor rápido streaming + progreso
    pg.click('form[data-form=importM3U] .seg span:has-text("Pegar texto")')
    pg.select_option('form[data-form=importM3U] select[name=defaultType]', 'live')
    pg.check('form[data-form=importM3U] input[name=verifyOnline]')
    pg.select_option('form[data-form=importM3U] select[name=importCat]', '__new__')
    pg.fill('form[data-form=importM3U] input[name=categoryName]', 'Lote Masivo Online')
    big_m3u = ['#EXTM3U'] + [f'#EXTINF:-1,Masivo Vivo {i}\n{MOCK_URL}/live/ok.m3u8?b={i}' for i in range(1, 46)] + [f'#EXTINF:-1,Masivo Caido {i}\n{MOCK_URL}/live/dead.m3u8?b={i}' for i in range(1, 11)]
    pg.fill('textarea[name=m3uText]', '\n'.join(big_m3u))
    pg.click('form[data-form=importM3U] button[type=submit]')
    pg.wait_for_selector('#importJobCard')
    wait_text(pg, '#importJobCard', 'Completada', timeout=20)
    card_txt = pg.inner_text('#importJobCard')
    assert '45 nuevos' in card_txt and '10 caídos omitidos' in card_txt, card_txt
    pg.screenshot(path=f'{OUT}/owner-import-progreso.png')
    pg.click('#importJobCard button[data-act=dismissImportJob]')
    ok('Importación grande con motor rápido streaming y progreso OK (45 nuevos, 10 caídos)')
    # Cargar 1 canal muerto sin verificar y probar botón 🧹 Limpiar caídos (oculta el caído)
    pg.click('form[data-form=importM3U] .seg span:has-text("Pegar texto")')
    pg.uncheck('form[data-form=importM3U] input[name=verifyOnline]')
    pg.select_option('form[data-form=importM3U] select[name=defaultType]', 'live')
    pg.select_option('form[data-form=importM3U] select[name=importCat]', '__new__')
    pg.fill('form[data-form=importM3U] input[name=categoryName]', 'Test Limpieza')
    pg.fill('textarea[name=m3uText]', f'#EXTM3U\n#EXTINF:-1,Vivo Limpieza\n{MOCK_URL}/live/ok.m3u8?cl=1\n#EXTINF:-1,Muerto Limpieza\n{MOCK_URL}/live/dead.m3u8?cl=2\n')
    pg.click('form[data-form=importM3U] button[type=submit]'); wait_text(pg, '#toast', 'Importado')
    pg.click('.subnav button[data-act=contentView][data-v=categorias]'); pg.wait_for_selector('td a:text-is("Test Limpieza")')
    pg.click('td a:text-is("Test Limpieza")'); pg.wait_for_selector('td:has-text("Muerto Limpieza")')
    pg.click('.cat-banner button[data-act=scanOfflineModal]'); pg.wait_for_selector('form[data-form=scanOffline]')
    pg.click('form[data-form=scanOffline] button[type=submit]')
    pg.wait_for_selector('#importJobCard'); wait_text(pg, '#importJobCard', 'Completada', timeout=15)
    assert '1 en mantenimiento' in pg.inner_text('#importJobCard'), pg.inner_text('#importJobCard')
    pg.click('#importJobCard button[data-act=dismissImportJob]')
    ok('Limpiador de caídos sobre catálogo ya cargado ocultó el canal muerto correctamente')
    # Mover en lote desde Cine 24hs TV a TV Favoritos + verificar separación estricta Películas
    pg.click('.kpi-card[data-act=contentType][data-val=live]'); pg.wait_for_selector('#itemsCard')
    pg.screenshot(path=f'{OUT}/owner-contenido-catalogo.png')
    cine_val = pg.eval_on_selector('#contentCatFilter', 's => [...s.options].find(o => o.text.includes("Cine 24hs TV")).value')
    pg.select_option('#contentCatFilter', cine_val)
    pg.wait_for_selector('td:has-text("Cine Accion TV")')
    pg.check('#selPageItems'); pg.wait_for_selector('#bulkMoveBtn:not([disabled])')
    pg.click('#bulkMoveBtn'); pg.wait_for_selector('form[data-form=moveItems]')
    target_val = pg.eval_on_selector('form[data-form=moveItems] select[name=target]', 's => [...s.options].find(o => o.text.includes("TV Favoritos")).value')
    pg.select_option('form[data-form=moveItems] select[name=target]', target_val)
    pg.click('form[data-form=moveItems] button[type=submit]'); wait_text(pg, '#toast', 'Se movieron 2 canales')
    ok('Mover canales en lote a "TV Favoritos" OK')
    # Vaciar catálogo
    pg.click('button[data-act=clearCatalogModal]'); pg.wait_for_selector('form[data-form=clearCatalog]')
    pg.click('form[data-form=clearCatalog] button[type=submit]'); wait_text(pg, '#toast', 'Se eliminaron')
    pg.wait_for_selector('text=Todavía no hay canales cargados.'); ok('Catálogo vaciado OK')
    # ---------- REVENDEDOR (celular) ----------
    m=br.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True, locale='es-AR', timezone_id='America/Argentina/Buenos_Aires'); r=m.new_page(); hook(r)
    r.goto(B+'/panel/'); _, rans = wait_captcha(r); r.fill('#lu','rev_juan'); r.fill('#lp','JuanClave2026'); r.fill('#captchaInput', rans); r.click('#login button[type=submit]'); r.wait_for_selector('.vip-wallet')
    assert r.inner_text('.stat.big .n').strip()=='20'; ok('Revendedor entra desde celular: Billetera VIP muestra saldo 20'); r.screenshot(path=f'{OUT}/rev-inicio-celular.png')
    # Demo
    r.click('nav a[href="#/nuevo"]'); r.wait_for_selector('form[data-form=newCustomer]')
    r.fill('form[data-form=newCustomer] input[name=username]','ana_demo'); r.fill('input[name=phone]','5493511234567'); r.click('form[data-form=newCustomer] button[type=submit]')
    r.wait_for_selector('text=Cliente creado'); fic=r.inner_text('#fichaText'); pw=re.search(r'clave (\S+)', r.inner_text('#modalBody')).group(1)
    assert 'ana_demo' in fic and '⭐ BIENVENIDO A MiTV' in fic, fic; ok(f'Demo creada (clave {pw}) con plantilla global WhatsApp')
    r.click('button[data-act=closeModal]')
    # Vincular TV + cambiar pantallas sin renovar + convertir demo
    dev=api('POST','/api/device/pair/start',{'fingerprint':'tv-living-001','name':'TV Living','platform':'webtv'})
    r.click('nav a[href="#/clientes"]'); r.wait_for_selector('td:has-text("ana_demo")'); r.click('td:has-text("ana_demo")'); r.wait_for_selector('text=Activar mes completo')
    r.click('button[data-act=pairForm]'); r.fill('form[data-form=pair] input[name=code]', dev['display']); r.click('form[data-form=pair] button[type=submit]'); t=toast(r); assert 'vinculada' in t, t
    poll=api('GET',f"/api/device/pair/poll?code={dev['code']}&secret={dev['pollSecret']}"); assert poll.get('status')=='activated', poll
    r.click('form[data-form=setScreens] .seg span:has-text("2 pantallas")')
    r.click('form[data-form=setScreens] button[type=submit]'); wait_text(r, '#toast', 'Pantallas actualizadas')
    r.click('form[data-form=renew] button[type=submit]'); r.wait_for_selector('text=Listo: ana_demo'); assert 'Saldo: 19' in r.inner_text('#modalBody'), r.inner_text('#modalBody'); ok('Pantallas sin renovar + Demo → mes completo OK (saldo 19)')
    r.click('button[data-act=closeModal]')
    # Créditos y aviso transferencia
    r.click('nav a[href="#/creditos"]'); r.wait_for_selector('.pack-card:has-text("Pack Plata")'); r.screenshot(path=f'{OUT}/rev-creditos-celular.png', full_page=True)
    r.fill('input[name=creditsRequested]','10'); r.fill('input[name=amountArs]','30000'); r.fill('input[name=reference]','Op 555'); r.click('form[data-form=transferReport] button[type=submit]'); toast(r); r.wait_for_selector('text=Pendiente'); ok('Revendedor avisó una transferencia')
    r.click('nav a[href="#/movimientos"]'); r.wait_for_selector('text=Demo → mes completo'); ok('Movimientos del revendedor OK')
    # /activar desde celular
    dev2=api('POST','/api/device/pair/start',{'fingerprint':'tv-cuarto-002','name':'TV Cuarto','platform':'webtv'})
    a=m.new_page(); hook(a); a.goto(B+'/activar?code='+dev2['code']); assert a.input_value('#code')==dev2['code']
    acid1, aans1 = wait_captcha(a)
    a.fill('#u','ana_demo'); a.fill('#p',pw); a.fill('#captchaInput', aans1); a.click('#btn'); wait_text(a,'#msg','Listo')
    p2=api('GET',f"/api/device/pair/poll?code={dev2['code']}&secret={dev2['pollSecret']}"); tvtoken=p2['token']; ok('/activar con CAPTCHA OK')
    # ---------- OWNER aprueba y verifica búsqueda por WhatsApp + cierre inactividad ----------
    nav_to(pg, '#/inicio'); pg.wait_for_selector('text=Transferencias para aprobar'); pg.screenshot(path=f'{OUT}/owner-inicio.png', full_page=True)
    pg.click('button[data-act=approveTr]'); pg.click('form[data-form=approveTr] button[type=submit]'); t=toast(pg); assert 'saldo 29' in t, t; ok('Owner aprobó transferencia: '+t)
    nav_to(pg, '#/clientes'); pg.fill('form[data-form=searchCustomers] input[name=s]', '3511234567'); pg.click('form[data-form=searchCustomers] button[type=submit]')
    pg.wait_for_selector('td:has-text("ana_demo")'); ok('Búsqueda de clientes por número de WhatsApp en UI OK')
    pg.click('td:has-text("ana_demo")'); pg.wait_for_selector('text=TV Living'); pg.wait_for_selector('text=TV Cuarto')
    pg.click('button[data-act=revokeDevice][data-name="TV Cuarto"]'); t=toast(pg); assert 'desvinculado' in t
    me=api('GET','/api/me',token=tvtoken); assert me.get('_status')==401, me; ok('Desvincular equipo revoca token al instante')
    pg.click('button[data-act=closeModal]')
    # Cierre automático tras 10 min de inactividad
    pg.evaluate("() => { sessionStorage.setItem('panel.lastActivity', String(Date.now() - 11 * 60 * 1000)); window.dispatchEvent(new Event('focus')); }")
    pg.wait_for_selector('#login:not(.hidden)')
    wait_captcha(pg)
    notice = pg.inner_text('#loginNotice')
    assert 'inactividad' in notice.lower(), notice
    ok('Cierre de sesión automático por inactividad + CAPTCHA renovado OK')
    br.close()
mock_srv.shutdown()
print('\nERRORES DE NAVEGADOR:', errors if errors else 'ninguno')
if errors: sys.exit(1)
