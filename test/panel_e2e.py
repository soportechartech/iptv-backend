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
    pg.on('console', lambda m: errors.append(f'console {m.type}: {m.text}') if m.type in ('error',) else None)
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
    # Verificar que NO guarda token en localStorage y que una pestaña nueva exige login (sin autologin del navegador)
    assert pg.evaluate("localStorage.getItem('panel.token')") is None, 'No debe guardar token en localStorage'
    tab2 = ctx.new_page(); hook(tab2); tab2.goto(B+'/panel/'); tab2.wait_for_selector('#login:not(.hidden)'); tab2.close()
    ok('Seguridad sesión: sin token en localStorage y pestaña nueva pide credenciales (sin autologin)')
    # Etapa 8: Verificar paleta nueva (#000000 / #8A2BFF) y modo oscuro por defecto + modo claro
    dark_bg = pg.evaluate("getComputedStyle(document.body).backgroundColor")
    assert dark_bg == 'rgb(0, 0, 0)', f'esperado fondo negro en modo oscuro, dio {dark_bg}'
    pg.screenshot(path=f'{OUT}/owner-etapa8-oscuro.png')
    pg.click('.side button[data-act=toggleTheme]')
    light_bg = pg.evaluate("getComputedStyle(document.body).backgroundColor")
    assert light_bg == 'rgb(255, 255, 255)', f'esperado fondo blanco en modo claro, dio {light_bg}'
    pg.screenshot(path=f'{OUT}/owner-etapa8-claro.png')
    pg.click('.side button[data-act=toggleTheme]')
    assert pg.evaluate("getComputedStyle(document.body).backgroundColor") == 'rgb(0, 0, 0)'
    ok('Etapa 8: paleta violeta/negro/blanco y cambio Oscuro ↔ Claro verificados')
    # Ajustes
    pg.click('nav a[href="#/ajustes"]'); pg.wait_for_selector('form[data-form=settings]')
    assert pg.locator('input[name=c3]').count() == 0, 'Etapa 3: no debe haber recargo por pantallas'
    pg.wait_for_selector('#tmdbKeyInput')
    pg.fill('input[name=brand_name]','MiTV')
    pg.fill('#waTplInput', '⭐ BIENVENIDO A {marca} ({plan})\nUsuario: {usuario}\nClave: {clave}\nPantallas: {pantallas}\nVence: {vencimiento}\nApp: {apk_url}')
    assert '⭐ BIENVENIDO A MiTV' in pg.inner_text('#waPreview'), pg.inner_text('#waPreview')
    pg.screenshot(path=f'{OUT}/owner-etapa4-ajustes.png')
    pg.click('form[data-form=settings] button[type=submit]'); assert 'guardados' in toast(pg); assert pg.inner_text('#brandName')=='MiTV'; ok('Ajustes guardados (marca MiTV, sección TMDB visible, plantilla WhatsApp y hasta 3 pantallas sin recargo)')
    # Packs
    pg.click('nav a[href="#/packs"]'); pg.wait_for_selector('text=Nuevo pack')
    for name,tier,cr,price in [('Pack Inicial','Inicial',10,30000),('Pack Plata','Plata',30,75000),('Pack Oro','Oro',100,200000)]:
        pg.click('button[data-act=packForm]'); pg.fill('input[name=name]',name); pg.fill('input[name=tier]',tier); pg.fill('input[name=credits]',str(cr)); pg.fill('input[name=priceArs]',str(price)); pg.click('form[data-form=pack] button[type=submit]'); toast(pg); pg.wait_for_selector(f'td:has-text("{name}")')
    ok('3 packs creados desde el panel (precios de ejemplo)')
    # Revendedor
    pg.click('nav a[href="#/revendedores"]'); pg.click('text=Nuevo revendedor')
    pg.fill('form[data-form=newReseller] input[name=username]','rev_juan'); pg.fill('form[data-form=newReseller] input[name=password]','JuanClave2026'); pg.fill('form[data-form=newReseller] input[name=displayName]','Juan'); pg.fill('form[data-form=newReseller] input[name=initialCredits]','5')
    pg.click('form[data-form=newReseller] button[type=submit]'); pg.wait_for_selector('text=Revendedor creado'); assert 'Saldo inicial: 5' in pg.inner_text('#fichaText'); ok('Revendedor rev_juan creado con 5 créditos y mensaje de acceso listo para WhatsApp')
    pg.click('button[data-act=closeModal]'); pg.click('td:has-text("rev_juan")'); pg.wait_for_selector('form[data-form=credits]')
    pg.fill('form[data-form=credits] input[name=amount]','15'); pg.fill('form[data-form=credits] input[name=note]','Transferencia BBVA #1234'); pg.click('form[data-form=credits] button[type=submit]'); t=toast(pg); assert 'Saldo nuevo: 20' in t, t; ok('Carga manual de 15 créditos → saldo 20')
    pg.click('button[data-act=closeModal]')
    pg.screenshot(path=f'{OUT}/owner-revendedores.png'); 
    # Contenido: interfaz reorganizada con tarjetas resumen + 3 pestañas (Catálogo, Categorías, Importar)
    pg.click('nav a[href="#/contenido"]'); pg.wait_for_selector('.content-kpis'); pg.wait_for_selector('.subnav')
    pg.click('.subnav button[data-act=contentView][data-v=importar]'); pg.wait_for_selector('form[data-form=importM3U]')
    pg.click('form[data-form=importM3U] .seg span:has-text("Pegar texto")')
    pg.uncheck('form[data-form=importM3U] input[name=verifyOnline]')
    m3u='#EXTM3U\n#EXTINF:-1 tvg-logo="" group-title="Noticias",Canal Noticias FAST\nhttps://example.com/live/noticias.m3u8\n#EXTINF:-1 group-title="Deportes",Deportes FAST\nhttps://example.com/live/deportes.m3u8\n#EXTINF:-1 group-title="Cine",Película propia\nhttps://example.com/vod/peli.mp4\n'
    pg.fill('textarea[name=m3uText]', m3u); pg.click('form[data-form=importM3U] button[type=submit]'); wait_text(pg,'#toast','Importado'); ok('Importación M3U desde pestaña Importar: '+pg.inner_text('#toast'))
    pg.click('.subnav button[data-act=contentView][data-v=categorias]'); pg.wait_for_selector('td a:text-is("Noticias")')
    pg.click('td a:text-is("Noticias")'); pg.wait_for_selector('text=Canal Noticias FAST')
    pg.click('button[data-act=toggleItem][data-field=hidden]'); pg.wait_for_selector('text=En mantenimiento'); ok('Canal puesto en mantenimiento desde el panel')
    # Agregar, probar verificador online (caído -> bloqueado, online -> agregado), verificar duplicado, editar y eliminar canal individual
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
    pg.screenshot(path=f'{OUT}/owner-agregar-canal.png')
    pg.click('form[data-form=item] button[type=submit]'); wait_text(pg, '#toast', 'Canal agregado')
    pg.wait_for_selector('td:has-text("Canal Música HD")'); pg.screenshot(path=f'{OUT}/owner-contenido.png'); ok('Verificador online bloqueó stream caído y agregó canal online en categoría nueva "Música"')
    # Botón Probar online en fila del catálogo
    pg.click('button[data-act=checkItemOnline][data-title="Canal Música HD"]'); wait_text(pg, '#toast', 'ONLINE'); ok('Botón Probar online en tabla de Contenido verificado')
    # Intentar cargar duplicado con distinta URL -> verificar aviso y omitir
    pg.click('.top button[data-act=itemForm]'); pg.wait_for_selector('form[data-form=item]')
    pg.fill('form[data-form=item] input[name=title]', 'Canal Música HD')
    pg.fill('form[data-form=item] input[name=sourceUrl]', f'{MOCK_URL}/live/ok.m3u8?dup=1')
    pg.click('#checkDupBtn'); wait_text(pg, '#dupCheckMsg', 'Ya existe')
    pg.click('form[data-form=item] button[type=submit]'); wait_text(pg, '#toast', 'Omitido'); ok('Duplicado detectado y omitido en alta individual')
    pg.click('button[data-act=itemForm][title="Editar canal"]'); pg.wait_for_selector('form[data-form=item]')
    pg.fill('form[data-form=item] input[name=title]', 'Canal Música 4K')
    pg.click('form[data-form=item] button[type=submit]'); wait_text(pg, '#toast', 'Canal actualizado')
    pg.wait_for_selector('td:has-text("Canal Música 4K")'); ok('Canal individual editado desde el panel')
    pg.click('button[data-act=deleteItem][data-title="Canal Música 4K"]'); wait_text(pg, '#toast', 'Canal eliminado')
    pg.wait_for_selector('text=No hay canales para este filtro.'); ok('Canal individual eliminado desde el panel')
    # Pestaña Categorías: ver canales de una categoría y eliminar categoría vacía
    pg.click('.subnav button[data-act=contentView][data-v=categorias]'); pg.wait_for_selector('#catsCard')
    pg.click('tr:has(a:text-is("Deportes")) button[data-act=openCategory]')
    pg.wait_for_selector('td:has-text("Deportes FAST")'); ok('Categoría de TV "Deportes" muestra sus canales en Contenido')
    pg.click('.subnav button[data-act=contentView][data-v=categorias]'); pg.wait_for_selector('#catsCard')
    pg.click('tr:has(a:text-is("Música")) button[data-act=deleteCategory]'); wait_text(pg, '#toast', 'Categoría eliminada')
    assert pg.locator('td a:text-is("Música")').count() == 0; ok('Categoría "Música" eliminada desde la pestaña Categorías')
    # Etapa 2 y 6: crear categoría manual, importar M3U con verificador online activo (omite 1 caído), sin mezclar TV/Películas y mover en lote
    pg.click('button[data-act=newCategoryForm]'); pg.wait_for_selector('form[data-form=newCategory]')
    pg.fill('form[data-form=newCategory] input[name=name]', 'TV Favoritos')
    pg.click('form[data-form=newCategory] button[type=submit]'); wait_text(pg, '#toast', 'creada')
    pg.wait_for_selector('td a:text-is("TV Favoritos")'); pg.screenshot(path=f'{OUT}/owner-contenido-categorias.png'); ok('Etapa 2: categoría "TV Favoritos" creada manualmente')
    pg.click('.subnav button[data-act=contentView][data-v=importar]'); pg.wait_for_selector('form[data-form=importM3U]')
    pg.click('form[data-form=importM3U] .seg span:has-text("Pegar texto")')
    pg.select_option('form[data-form=importM3U] select[name=importCat]', '__new__')
    pg.fill('form[data-form=importM3U] input[name=categoryName]', 'Cine 24hs TV')
    pg.fill('textarea[name=m3uText]', f'#EXTM3U\n#EXTINF:-1,Cine Accion TV\n{MOCK_URL}/movie/ok.mp4\n#EXTINF:-1,Cine Comedia TV\n{MOCK_URL}/live/ok.m3u8\n#EXTINF:-1,Canal Caido M3U\n{MOCK_URL}/live/dead.m3u8\n')
    pg.click('form[data-form=importM3U] button[type=submit]'); wait_text(pg, '#toast', '1 caídas omitidas')
    pg.wait_for_selector('#importReport'); assert 'Canal Caido M3U' in pg.inner_text('#importReport'); ok('Importación M3U con verificador online insertó 2 y omitió 1 caído (reporte visible)')
    # Reimportar la misma lista con distinta URL y skipDuplicates tildado -> 2 duplicadas
    pg.click('form[data-form=importM3U] .seg span:has-text("Pegar texto")')
    pg.uncheck('form[data-form=importM3U] input[name=verifyOnline]')
    pg.fill('textarea[name=m3uText]', '#EXTM3U\n#EXTINF:-1,Cine Accion TV\nhttps://example.com/movie/accion24_v2.mp4\n#EXTINF:-1,Cine Comedia TV\nhttps://example.com/movie/comedia24_v2.mp4\n')
    pg.click('form[data-form=importM3U] button[type=submit]'); wait_text(pg, '#toast', '2 duplicadas'); ok('M3U omitió 2 canales duplicados automáticamente')
    # Importar desde Xtream Codes (conectar, listar categorías y filtrar caídos online)
    pg.fill('#xtreamForm input[name=serverUrl]', MOCK_URL)
    pg.fill('#xtreamForm input[name=username]', 'xuser')
    pg.fill('#xtreamForm input[name=password]', 'xpass')
    pg.click('#xtreamInspectBtn'); wait_text(pg, '#xtreamInfoMsg', 'Conectado')
    pg.wait_for_selector('#xtreamCatFilterWrap:not(.hidden)')
    pg.screenshot(path=f'{OUT}/owner-contenido-importar.png')
    pg.click('#xtreamForm button[type=submit]'); wait_text(pg, '#toast', 'Xtream importado')
    pg.click('.subnav button[data-act=contentView][data-v=categorias]'); pg.wait_for_selector('td a:text-is("Xtream Deportes")')
    pg.click('tr:has(a:text-is("Xtream Deportes")) button[data-act=openCategory]')
    pg.wait_for_selector('td:has-text("ESPN Xtream HD")')
    assert 'Canal Caido Xtream' not in pg.inner_text('#itemsCard'); ok('Xtream Codes: conexión, categorías e importación filtrando caídos OK')
    # Importación grande (>40 enlaces) con verificador online en segundo plano + barra de progreso en vivo
    pg.click('.subnav button[data-act=contentView][data-v=importar]'); pg.wait_for_selector('form[data-form=importM3U]')
    pg.click('form[data-form=importM3U] .seg span:has-text("Pegar texto")')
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
    ok('Importación grande en segundo plano con verificador online y barra de progreso OK (45 nuevos, 10 caídos omitidos)')
    # Probar tarjeta KPI "TV en vivo" -> va directo a Catálogo filtrado y luego verificar separación estricta Películas
    pg.click('.kpi-card[data-act=contentType][data-val=live]')
    pg.wait_for_selector('#itemsCard'); pg.screenshot(path=f'{OUT}/owner-contenido-catalogo.png')
    pg.click('.side button[data-act=toggleTheme]'); pg.screenshot(path=f'{OUT}/owner-contenido-catalogo-claro.png'); pg.click('.side button[data-act=toggleTheme]')
    pg.click('#itemsCard button[data-act=contentType][data-val=movie]')
    pg.wait_for_selector('#itemsCard button[data-act=contentType][data-val=movie].on')
    assert 'Cine Accion TV' not in pg.inner_text('#itemsCard'); ok('Etapa 6: canales TV con .mp4 no se mezclan en Películas')
    # Filtrar por categoría desde el desplegable del Catálogo, seleccionar 2 canales y moverlos en lote a "TV Favoritos"
    cine_val = pg.eval_on_selector('#contentCatFilter', 's => [...s.options].find(o => o.text.includes("Cine 24hs TV")).value')
    pg.select_option('#contentCatFilter', cine_val)
    pg.wait_for_selector('td:has-text("Cine Accion TV")')
    pg.wait_for_selector('#selPageItems'); pg.check('#selPageItems')
    pg.wait_for_selector('#bulkMoveBtn:not([disabled])')
    pg.screenshot(path=f'{OUT}/owner-etapa2-mover.png')
    pg.click('#bulkMoveBtn'); pg.wait_for_selector('form[data-form=moveItems]')
    target_val = pg.eval_on_selector('form[data-form=moveItems] select[name=target]', 's => [...s.options].find(o => o.text.includes("TV Favoritos")).value')
    pg.select_option('form[data-form=moveItems] select[name=target]', target_val)
    pg.click('form[data-form=moveItems] button[type=submit]'); wait_text(pg, '#toast', 'Se movieron 2 canales')
    pg.click('.subnav button[data-act=contentView][data-v=categorias]'); pg.wait_for_selector('td a:text-is("TV Favoritos")')
    pg.click('tr:has(a:text-is("TV Favoritos")) button[data-act=openCategory]')
    pg.wait_for_selector('td:has-text("Cine Accion TV")'); pg.wait_for_selector('td:has-text("Cine Comedia TV")'); ok('Etapa 2: 2 canales movidos en lote a "TV Favoritos"')
    # Eliminar todos los canales y categorías desde el modal y verificar
    pg.click('button[data-act=clearCatalogModal]'); pg.wait_for_selector('form[data-form=clearCatalog]')
    pg.screenshot(path=f'{OUT}/owner-vaciar-catalogo.png')
    pg.click('form[data-form=clearCatalog] button[type=submit]'); wait_text(pg, '#toast', 'Se eliminaron')
    pg.wait_for_selector('text=Todavía no hay canales cargados.'); ok('Todos los canales y categorías eliminados al mismo tiempo')
    ctx.storage_state(path='/tmp/owner.json')
    # ---------- REVENDEDOR (celular) ----------
    m=br.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True, locale='es-AR', timezone_id='America/Argentina/Buenos_Aires'); r=m.new_page(); hook(r)
    r.goto(B+'/panel/'); _, rans = wait_captcha(r); r.fill('#lu','rev_juan'); r.fill('#lp','JuanClave2026'); r.fill('#captchaInput', rans); r.click('#login button[type=submit]'); r.wait_for_selector('text=créditos disponibles')
    assert r.inner_text('.stat.big .n').strip()=='20'; ok('Revendedor entra desde el celular con CAPTCHA: saldo 20'); r.screenshot(path=f'{OUT}/rev-inicio-celular.png')
    # Demo
    r.click('nav a[href="#/nuevo"]'); r.wait_for_selector('form[data-form=newCustomer]')
    r.fill('form[data-form=newCustomer] input[name=username]','ana_demo'); r.fill('input[name=phone]','5493511234567'); r.click('form[data-form=newCustomer] button[type=submit]')
    r.wait_for_selector('text=Cliente creado'); fic=r.inner_text('#fichaText'); pw=re.search(r'clave <b>|clave ', r.inner_text('#modalBody')) and re.search(r'clave (\S+)', r.inner_text('#modalBody')).group(1)
    assert 'ana_demo' in fic and '⭐ BIENVENIDO A MiTV' in fic, fic; ok(f'Demo creada (clave generada {pw}); ficha WhatsApp personalizada por Owner aplicada al revendedor'); r.screenshot(path=f'{OUT}/rev-ficha-celular.png')
    href=r.get_attribute('#modalBody a.btn.ok','href'); assert href.startswith('https://wa.me/5493511234567?text='); ok('Botón WhatsApp apunta al número del cliente')
    r.click('button[data-act=closeModal]')
    # Pair from reseller
    dev=api('POST','/api/device/pair/start',{'fingerprint':'tv-living-001','name':'TV Living','platform':'webtv'})
    r.click('nav a[href="#/clientes"]'); r.wait_for_selector('td:has-text("ana_demo")'); r.click('td:has-text("ana_demo")'); r.wait_for_selector('text=Activar mes completo')
    r.click('button[data-act=pairForm]'); r.fill('form[data-form=pair] input[name=code]', dev['display']); r.click('form[data-form=pair] button[type=submit]'); t=toast(r); assert 'vinculada' in t, t
    poll=api('GET',f"/api/device/pair/poll?code={dev['code']}&secret={dev['pollSecret']}"); assert poll.get('status')=='activated', poll; ok(f"TV vinculada desde el panel con el código {dev['display']} → la TV recibe acceso")
    # Cambiar pantallas sin renovar (revendedor, 0 créditos) y convertir demo
    r.wait_for_selector('form[data-form=setScreens]')
    r.click('form[data-form=setScreens] .seg span:has-text("2 pantallas")')
    r.click('form[data-form=setScreens] button[type=submit]'); wait_text(r, '#toast', 'Pantallas actualizadas')
    r.wait_for_selector('form[data-form=renew]')
    cost=r.inner_text('#renewCost'); r.click('form[data-form=renew] button[type=submit]'); r.wait_for_selector('text=Listo: ana_demo'); assert 'Saldo: 19' in r.inner_text('#modalBody'), r.inner_text('#modalBody'); ok('Pantallas cambiadas sin renovar + Demo → mes completo: costo "'+cost.split('\n')[0]+'", saldo 19')
    r.click('button[data-act=closeModal]')
    # Transfer report
    r.click('nav a[href="#/creditos"]'); r.wait_for_selector('text=Pack Plata'); r.screenshot(path=f'{OUT}/rev-creditos-celular.png', full_page=True)
    r.fill('input[name=creditsRequested]','10'); r.fill('input[name=amountArs]','30000'); r.fill('input[name=reference]','Op 555'); r.click('form[data-form=transferReport] button[type=submit]'); toast(r); r.wait_for_selector('text=Pendiente'); ok('Revendedor avisó una transferencia')
    r.click('nav a[href="#/movimientos"]'); r.wait_for_selector('text=Demo → mes completo'); ok('Movimientos del revendedor muestran el gasto')
    # /activar from phone (con verificación de CAPTCHA)
    dev2=api('POST','/api/device/pair/start',{'fingerprint':'tv-cuarto-002','name':'TV Cuarto','platform':'webtv'})
    a=m.new_page(); hook(a); a.goto(B+'/activar?code='+dev2['code']); assert a.input_value('#code')==dev2['code']
    acid1, aans1 = wait_captcha(a)
    a.screenshot(path=f'{OUT}/activar-captcha-celular.png')
    a.fill('#u','ana_demo'); a.fill('#p','mala'); a.fill('#captchaInput','00000'); a.click('#btn'); bad_cap=wait_text(a,'#msg','verificación')
    acid2, aans2 = wait_captcha(a, prev_id=acid1)
    a.fill('#p','mala'); a.fill('#captchaInput', aans2); a.click('#btn'); bad=wait_text(a,'#msg','Usuario o clave')
    acid3, aans3 = wait_captcha(a, prev_id=acid2)
    a.fill('#p',pw); a.fill('#captchaInput', aans3); a.click('#btn'); wait_text(a,'#msg','Listo'); p2=api('GET',f"/api/device/pair/poll?code={dev2['code']}&secret={dev2['pollSecret']}"); tvtoken=p2['token']; ok('/activar: CAPTCHA malo → "'+bad_cap+'"; clave mala → "'+bad+'"; clave buena → '+a.inner_text('#msg'))
    a.screenshot(path=f'{OUT}/activar-celular.png')
    # ---------- OWNER aprueba ----------
    pg.click('nav a[href="#/inicio"]'); pg.wait_for_selector('text=Transferencias para aprobar'); pg.screenshot(path=f'{OUT}/owner-inicio.png', full_page=True)
    pg.click('button[data-act=approveTr]'); pg.click('form[data-form=approveTr] button[type=submit]'); t=toast(pg); assert 'saldo 29' in t, t; ok('Owner aprobó la transferencia: '+t)
    pg.click('nav a[href="#/clientes"]'); pg.wait_for_selector('td:has-text("ana_demo")'); assert 'rev_juan' in pg.inner_text('#custList'); pg.click('td:has-text("ana_demo")'); pg.wait_for_selector('text=TV Living'); pg.wait_for_selector('text=TV Cuarto'); ok('Owner ve el cliente con su revendedor y los 2 equipos vinculados')
    pg.screenshot(path=f'{OUT}/owner-cliente.png')
    pg.click('button[data-act=revokeDevice][data-name="TV Cuarto"]'); t=toast(pg); assert 'desvinculado' in t
    me=api('GET','/api/me',token=tvtoken); assert me.get('_status')==401, me; ok('Desvincular "TV Cuarto": su sesión queda anulada al instante ('+me.get('message','')+')')
    pg.screenshot(path=f'{OUT}/owner-cliente.png')
    pg.click('button[data-act=closeModal]')
    # Etapa 1 Owner: cliente 12 meses → cambiar pantallas sin renovar → sumar 1 mes (13m) → fecha manual
    pg.click('button[data-act=go][data-href="#/nuevo"]'); pg.wait_for_selector('form[data-form=newCustomer]')
    pg.click('form[data-form=newCustomer] .seg span:has-text("Mensual")')
    pg.select_option('form[data-form=newCustomer] select[name=months]', '12')
    pg.fill('form[data-form=newCustomer] input[name=username]', 'cli_anual')
    pg.click('form[data-form=newCustomer] button[type=submit]'); pg.wait_for_selector('text=Cliente creado')
    pg.click('button[data-act=closeModal]')
    pg.click('nav a[href="#/clientes"]'); pg.wait_for_selector('td:has-text("cli_anual")'); pg.click('td:has-text("cli_anual")')
    pg.wait_for_selector('form[data-form=setExpiry]')
    assert '+30 días sumados al vencimiento actual' in pg.inner_text('#renewCost'), pg.inner_text('#renewCost')
    pg.click('form[data-form=setScreens] .seg span:has-text("3 pantallas")')
    pg.click('form[data-form=setScreens] button[type=submit]'); wait_text(pg, '#toast', 'Pantallas actualizadas')
    pg.screenshot(path=f'{OUT}/owner-etapa1-cliente.png')
    pg.click('form[data-form=renew] button[type=submit]'); pg.wait_for_selector('text=Listo: cli_anual')
    pg.click('button[data-act=closeModal]')
    pg.click('td:has-text("cli_anual")'); pg.wait_for_selector('form[data-form=setExpiry]')
    pg.fill('form[data-form=setExpiry] input[name=expiresAt]', '2028-06-15T20:30')
    pg.click('form[data-form=setExpiry] button[type=submit]'); wait_text(pg, '#toast', 'Fecha de vencimiento actualizada')
    assert '15/06/2028' in pg.inner_text('.kv'), pg.inner_text('.kv'); ok('Etapa 1 Owner: pantallas independientes, 12m+1m suma y fecha manual OK')
    pg.click('button[data-act=closeModal]'); pg.click('nav a[href="#/movimientos"]'); pg.wait_for_selector('text=Carga por transferencia'); pg.screenshot(path=f'{OUT}/owner-movimientos.png'); ok('Owner ve el historial completo de créditos')
    # Pause reseller → reseller can't create
    pg.click('nav a[href="#/revendedores"]'); pg.click('td:has-text("rev_juan")'); pg.click('form[data-form=resellerState] .seg span:has-text("Pausado")'); pg.click('form[data-form=resellerState] button[type=submit]'); toast(pg)
    r.click('nav a[href="#/nuevo"]'); r.wait_for_selector('form[data-form=newCustomer]'); r.fill('form[data-form=newCustomer] input[name=username]','otro_demo'); r.click('form[data-form=newCustomer] button[type=submit]'); t=toast(r); ok('Revendedor pausado no puede crear: "'+t+'"')
    # Verificar cierre automático tras 10 minutos de inactividad en el panel
    pg.evaluate("() => { sessionStorage.setItem('panel.lastActivity', String(Date.now() - 11 * 60 * 1000)); window.dispatchEvent(new Event('focus')); }")
    pg.wait_for_selector('#login:not(.hidden)')
    wait_captcha(pg)
    notice = pg.inner_text('#loginNotice')
    assert 'inactividad' in notice.lower(), notice
    assert pg.input_value('#lu') == '' and pg.input_value('#lp') == '' and pg.input_value('#captchaInput') == ''
    pg.screenshot(path=f'{OUT}/owner-sesion-inactividad.png')
    ok('Cierre de sesión automático tras 10 min de inactividad + campos limpios + CAPTCHA renovado verificado: ' + notice)
    br.close()
mock_srv.shutdown()
print('\nERRORES DE NAVEGADOR:', errors if errors else 'ninguno')
