# AstralTV — backend, panel, Web App TV y app Android

**AstralTV** es la marca del servicio. Este repo tiene el backend del plan maestro (etapas 1 a 4): roles **Owner / Revendedor / Cliente**, **créditos con libro contable inalterable**, **demos de 1 h y 2 h** con cupo diario, **vinculación de TV por código de 6 dígitos**, **tope estricto de 1 a 3 pantallas** y **enlaces de reproducción temporales**. Está pensado para correr en una netbook con **Debian 13**.

> Usalo solo con contenido propio, licenciado, canales FAST o señales con autorización del titular (ver el encuadre legal del plan).

## Arquitectura

```
Paneles / APK / Web App TV ──HTTPS──► Tailscale Funnel :8443 ──► netbook (Debian 13, junto a ChaRTech)
                                                           ├─ Node.js 20 + Fastify  (este proyecto, :8090 solo local)
                                                           ├─ PostgreSQL 17         (usuarios, créditos, ledger, catálogo)
                                                           └─ Redis                 (pantallas en vivo, códigos, demos/día, tickets)
Mercado Pago ──webhook──► Sim "IPTV · Mercado Pago → Créditos" ──► /api/internal/mp/payment
Sim "IPTV · Resumen diario y monitoreo" ──► /api/internal/{summary,health,mp/reconcile}
```

El **video no pasa por la netbook**: `/s/<ticket>` valida todo y redirige (302) al origen. La conexión de tu casa solo carga con la API, que es liviana.

## Instalación (Debian 13)

```bash
# 1) Copiar la carpeta a la netbook (pendrive, scp, etc.) y entrar
cd iptv-backend
# 2) Instalar todo (PostgreSQL, Redis, Node, servicio, backups, configuración de la tapa)
sudo bash deploy/install.sh
# 3) Crear tu usuario Owner
cd /opt/iptv-backend && sudo -u iptv npm run create-owner -- dueno 'UnaClaveLarga2026'
# 4) Publicar en Internet sin tocar ChaRTech: deploy/TAILSCALE_FUNNEL.md
sudo tailscale funnel --bg --https=8443 http://127.0.0.1:8090
# 5) Editar /opt/iptv-backend/.env (PUBLIC_BASE_URL, CORS_ORIGINS, MP_*) y reiniciar
sudo systemctl restart iptv-backend
```

Comandos útiles: `systemctl status iptv-backend`, `journalctl -u iptv-backend -f`, `sudo /usr/local/bin/iptv-backup`.
Para actualizar: copiá la carpeta nueva (o `git pull` en tu copia del repo) y volvé a correr `sudo bash deploy/install.sh`. Conserva `.env`, la base y la carpeta `apk/`, instala dependencias nuevas, corre las migraciones y reinicia el servicio.

## Panel web (Etapa 2)

Lo sirve el mismo servidor, no hace falta instalar nada aparte:
- **Panel Owner y Revendedor:** `https://chartech.jaglion-caiman.ts.net:8443/panel/`. Entran con el mismo login y cada uno ve lo suyo. Funciona en celular y se puede "Agregar a pantalla de inicio".
- **Activar TV desde el celular:** `https://chartech.jaglion-caiman.ts.net:8443/activar` (acepta `?code=123456` para un QR).

**Revendedor:** saldo y demos del día, alta de demo o cliente con costo en vivo, ficha lista para copiar o mandar por WhatsApp, "Activar mes completo", renovar, vincular TV con los 6 números, liberar pantallas, ver y desvincular equipos, nueva clave, comprar créditos con Mercado Pago, avisar transferencias y ver movimientos.
**Owner:** inicio con métricas, transferencias para aprobar y vencimientos; revendedores (alta, carga o descuento de créditos con comprobante, pausar o bloquear, cupo de demos); todos los clientes; historial de créditos con filtros; packs de Mercado Pago; contenido (importar M3U, ocultar categorías, destacar, poner canales en mantenimiento); avisos en pantalla y versiones del APK; ajustes del negocio.

Primer paso después de instalar: **Ajustes**. Revisá la marca (AstralTV) y, si usás otro dominio, el link del APK y el de la Web App TV, porque van en la ficha de WhatsApp. Si los dejás vacíos se usan los de la netbook.

## Web App y modo Smart TV (Etapa 3)

`https://chartech.jaglion-caiman.ts.net:8443/tv/`. Es una página web pensada para el control remoto (flechas + OK + Atrás) que anda en **Samsung (Tizen)**, **LG (webOS)**, navegadores de TV Box y también en la compu o el celular. Si un Smart TV entra a la raíz del dominio, lo manda solo a `/tv/`.

- **Vinculación:** la tele muestra un código de 6 dígitos que se renueva solo. El cliente lo escribe en `/activar` desde el celular (o se lo pasa al revendedor, que lo carga en el panel) y la tele entra sola. También se puede ingresar con usuario y clave.
- **Inicio:** avisos, seguir viendo, favoritos y destacados. **TV en vivo:** categorías y canales, zapping con ▲▼ / CH+ CH− / números. **Películas y Series:** grillas por categoría con búsqueda, ficha, temporadas y paso automático al capítulo siguiente. **Mi cuenta:** plan, pantallas y vencimiento.
- **Reproductor:** usa el HLS nativo de la tele cuando existe y, si no, `hls.js` o `mpegts.js` (servidos por la propia netbook en `/tv/vendor/`). Selector de audio y subtítulos, latidos cada 30 s, guarda el progreso y libera la pantalla al salir.
- Si se corta el servicio (vencido, pausado o tope de pantallas) muestra el motivo en pantalla.

En **Ajustes** del panel, el campo "Web App TV" puede quedar vacío: la ficha de WhatsApp usa sola `PUBLIC_BASE_URL/tv`. Lo mismo con el link del APK (usa `PUBLIC_BASE_URL/apk/AstralTV.apk`).

**Límites a tener en cuenta (Web App):**
- La página es `https://`. Las fuentes `http://` **no se reproducen dentro del navegador** (contenido mixto); en esos casos usá la app Android, que sí las reproduce.
- `hls.js` y `mpegts.js` leen el video con JavaScript: el servidor de origen tiene que permitir **CORS**. Las teles con HLS nativo no lo necesitan.
- No hay guía de programación (EPG): el backend todavía no la guarda.

## App Android y Android TV (Etapa 4)

Carpeta `android/`: app nativa en **Kotlin + Jetpack Compose + ExoPlayer (Media3)**. Un solo APK para celular, tablet, **Android TV / Google TV, TV Box y Fire TV** (aparece en el inicio de la tele con su banner).

- **Ingreso:** en la tele muestra el código de 6 dígitos (igual que la Web App); en el celular pide usuario y clave (también puede usar código).
- **Navegación:** menú lateral con control remoto en TV y pantallas anchas; barra inferior en celular. Todo elemento elegido se marca con borde celeste.
- **Reproductor ExoPlayer:** HLS, MPEG-TS y MP4/MKV; reproduce fuentes `http://` y sigue redirecciones https→http. En vivo: ▲▼, CH+ CH−, números o los botones ⏮ ⏭ cambian de canal. Películas: ◀▶ salta 10 s y retoma donde quedó. Series: al terminar cuenta 10 s y pasa al capítulo siguiente. Selector de audio y subtítulos, latidos, `/api/stop` al salir (también con el botón Home).
- **Actualización OTA:** al abrir consulta `/api/app/latest`; si hay una versión mayor la ofrece, la descarga e instala (en Android 8+ pide permiso "instalar apps desconocidas" la primera vez). Si la versión está marcada como obligatoria no deja posponerla.

### Cómo se compila (GitHub Actions)

`android/ci/android-apk.yml` es el flujo de GitHub Actions. **Tiene que estar en `.github/workflows/android-apk.yml`** para funcionar (moverlo requiere un token con permiso `workflow` o hacerlo desde la web de GitHub). Una vez ahí:

- Cada cambio en `android/` compila el APK y lo deja en **Actions → la ejecución → Artifacts** (`AstralTV-1.0.N`).
- En `main`, además crea una **Release `apk-v1.0.N`** con el APK adjunto.
- La versión es `1.0.N` y el código de versión es `N` (número de ejecución), así cada APK nuevo es "mayor" que el anterior.
- La **firma** sale de los secretos del repo `ASTRAL_KEYSTORE_BASE64`, `ASTRAL_KEYSTORE_PASSWORD`, `ASTRAL_KEY_ALIAS` y `ASTRAL_KEY_PASSWORD`. **Guardá una copia de esa clave fuera de GitHub**: sin la misma firma, los clientes no pueden actualizar encima y tienen que desinstalar.
- La URL del servidor queda dentro del APK. Para cambiarla, creá la variable del repo `ASTRAL_API_URL` (Settings → Secrets and variables → Actions → Variables).

Compilar a mano (Android Studio o consola, JDK 17+ y Android SDK 35): `cd android && ./gradlew assembleDebug` (o `-PastralApiUrl=https://otro-dominio`).

### Publicar una versión para los clientes

El repo es privado, así que el APK se sirve desde la netbook: `https://chartech.jaglion-caiman.ts.net:8443/apk/AstralTV.apk` (va en la ficha de WhatsApp y sirve para la app **Downloader** de Fire TV).

```bash
cd /opt/iptv-backend
# Opción A: bajar el APK de la última Release de GitHub (necesita GITHUB_TOKEN de solo lectura en .env)
sudo -u iptv npm run publicar-apk -- --github --notas "Mejoras en el reproductor"
# Opción B: un APK que ya copiaste a la netbook
sudo -u iptv npm run publicar-apk -- /tmp/AstralTV-1.0.12.apk --obligatoria
```

El script lo copia a `apk/` (queda como `AstralTV.apk` y `AstralTV-1.0.N.apk`) y lo registra en "versiones del APK": las apps instaladas lo ofrecen solas al abrirse. También podés cargar la versión a mano en el panel Owner.

## Reglas de negocio (por defecto, editables en `PUT /api/owner/settings`)

| Regla | Valor por defecto |
|---|---|
| 1 crédito | 30 días (`days_per_credit`) |
| Costo por pantallas | 1, 2 o 3 pantallas = 1 crédito (`credit_cost_by_screens`, ej. `{"1":1,"2":1,"3":2}` para recargo) |
| Demos | 1 h o 2 h (`demo_hours_allowed`), no descuentan créditos |
| Cupo de demos | 15 por día por revendedor (`default_daily_demo_limit`; por revendedor con `dailyDemoLimit`). El día se cuenta en hora de Argentina |
| Renovación | Si está vigente, **suma** 30 días al vencimiento; si venció, arranca hoy |
| Convertir demo | "Activar mes completo" = 1 crédito, 30 días desde ahora, mismo usuario y TV vinculada |
| Owner | Crea clientes directos sin costo (también por `days` libres) |
| Suspender revendedor | `paused` (puede ver, no crear) o `blocked` (no entra). Su red: `keep_clients` (siguen hasta vencer) o `pause_network` (se corta y vuelve al reactivar) |
| Pantallas | Latido cada 30 s; el cupo se libera a los `SCREEN_TTL_SECONDS` (75 s) sin latido o al instante con "Liberar pantallas" |
| Ledger | Solo INSERT (la base rechaza UPDATE/DELETE/TRUNCATE). Correcciones = movimiento compensatorio |
| Mercado Pago | Acredita una sola vez por pago; un contracargo/devolución descuenta (el saldo puede quedar negativo) |

## API

Todas las respuestas de error tienen la forma `{ "error": "<codigo>", "message": "<texto para mostrar>" }`.

### Ingreso
| Método | Ruta | Uso |
|---|---|---|
| POST | `/api/staff/login` | Owner/Revendedor `{username,password}` → `token` (12 h) |
| POST | `/api/device/login` | Cliente `{username,password,fingerprint,name,platform}` → token de dispositivo (180 días) |
| POST | `/api/device/pair/start` | TV `{fingerprint,name,platform}` → `{code, display:"849-215", pollSecret, expiresIn:600}` |
| GET | `/api/device/pair/poll?code=&secret=` | TV consulta cada 3 s → `pending` / `activated` + `token` / `expired` |
| POST | `/api/pair/activate` | Página /activar del celular `{code,username,password}` (20 intentos fallidos/10 min por IP) |

### Panel Owner (`Authorization: Bearer <token owner>`)
`GET/POST /api/owner/resellers` · `PATCH /api/owner/resellers/:id` (status, suspendPolicy, dailyDemoLimit, password)
`POST /api/owner/credits` `{resellerId, amount(±), source: manual_transfer|manual_cash|manual_usdt|manual_adjust|bonus, note}` · `GET /api/owner/ledger?resellerId=&from=&to=`
`GET /api/owner/transfer-reports` · `POST /api/owner/transfer-reports/:id/approve|reject`
`GET/POST /api/owner/packs` · `PATCH /api/owner/packs/:id` (packs de Mercado Pago)
`POST/GET /api/owner/customers` · `GET/PATCH /api/owner/customers/:id` · `POST .../renew` · `.../reset-password` · `.../release-screens`
`GET/PUT /api/owner/settings`
`POST /api/owner/catalog/import` `{m3uText | m3uUrl, mode: merge|replace, defaultType: live|movie|series}` · `GET/PATCH /api/owner/catalog/categories[/:id]` · `GET/PATCH /api/owner/catalog/items[/:id]` (featured, hidden = mantenimiento, sortOrder)
`GET /api/owner/dashboard` · `GET /api/owner/customers/:id/whatsapp` · `POST /api/owner/pair` · `POST /api/{owner|reseller}/customers/:id/devices/:deviceId/revoke` (desvincular equipo)
`GET/POST /api/owner/app-versions` (actualización OTA del APK) · `GET/POST/PATCH /api/owner/announcements` (avisos en pantalla)

### Panel Revendedor (`Authorization: Bearer <token revendedor>`)
| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/reseller/me` | Saldo, demos de hoy y cupo, costos, cantidad por vencer |
| POST | `/api/reseller/customers` | `{username, password?, kind:'demo', demoHours:1\|2}` o `{kind:'monthly', months, maxScreens}` → incluye `whatsapp` (ficha lista) |
| GET | `/api/reseller/customers?filter=all\|active\|demos\|expiring72h\|expired&search=` | Listado / pestaña "Por vencer en 72 hs" |
| POST | `/api/reseller/customers/:id/renew` | Renovar o **Activar mes completo** sobre una demo |
| GET | `/api/reseller/customers/:id/whatsapp` | Ficha para copiar |
| POST | `/api/reseller/customers/:id/release-screens` | **Liberar pantallas** |
| POST | `/api/reseller/customers/:id/reset-password` | Nueva clave + ficha |
| PATCH | `/api/reseller/customers/:id` | Desactivar/activar, nombre, teléfono, notas |
| POST | `/api/reseller/pair` | `{code, customerId}`: "pasame los 6 números de la tele" |
| GET | `/api/reseller/ledger` | Movimientos propios |
| GET | `/api/reseller/packs` · POST `/api/reseller/packs/:id/checkout` | **Comprar créditos con Mercado Pago** → `checkoutUrl` |
| POST/GET | `/api/reseller/transfer-reports` | **Informar transferencia al Owner** |

### App del cliente (`Authorization: Bearer <token dispositivo>`)
| Método | Ruta | Uso |
|---|---|---|
| GET | `/api/me` | Estado de la cuenta y vencimiento |
| GET | `/api/home` | Continuar viendo, destacados, favoritos, avisos, última versión del APK |
| GET | `/api/catalog?type=live\|movie\|series` | Categorías con nombres y logos (**sin URLs**); series agrupadas por temporada |
| PUT/DELETE | `/api/favorites/:itemId` | Favoritos |
| POST | `/api/play` `{itemId}` | Valida vencimiento y pantallas → `streamUrl` temporal (`/s/<ticket>`) |
| POST | `/api/heartbeat` `{itemId?, positionS?, durationS?}` | Cada 30 s; si devuelve `ok:false` la app corta y muestra `message` |
| POST | `/api/stop` | Libera la pantalla al salir del reproductor |
| GET | `/api/app/latest` | Público: última versión del APK |
| GET | `/api/brand` | Público: nombre de la marca (pantalla de código) |
| GET | `/apk/AstralTV.apk` | Público: descarga del APK publicado en la netbook |

### Internas para Sim (`X-Internal-Key: <INTERNAL_API_KEY>`)
`POST /api/internal/mp/payment` · `POST /api/internal/mp/reconcile` · `GET /api/internal/summary` · `GET /api/internal/health`

## Pruebas

`test/panel_e2e.py` recorre el panel en un navegador real (Owner en escritorio y revendedor en celular, 21 pasos). Requiere Playwright y una base de prueba.

`test/smoke.js` recorre los flujos completos (27 casos: créditos, demos y cupo, conversión, renovación, ledger inalterable, M3U sin URLs, vinculación por código, tope de pantallas con concurrencia, liberar pantallas, mantenimiento, suspensión, vencimiento, Mercado Pago idempotente y contracargo, transferencias, fuerza bruta). Ejecutalo **solo contra una base de prueba**:
```bash
OWNER_USER=dueno OWNER_PASS='...' BASE_URL=http://127.0.0.1:8090 npm run test:smoke
```

## Seguridad: qué protege y qué no
- La app nunca recibe la lista M3U ni las URLs de origen dentro del catálogo.
- Cada Play genera un ticket que se vuelve a validar en cada apertura (vencimiento, pantallas, suspensión).
- **Límite:** con redirección, una vez que el reproductor abre el stream, la URL final del origen queda a la vista de quien inspeccione el tráfico. Para blindarla de verdad, el origen tiene que aceptar **URLs firmadas que caducan** (Bunny CDN, Cloudflare Stream, Flussonic, etc.). Firmalas en `resolveStreamUrl()` dentro de `src/services/catalog.js`.

## Etapas
1. ✔ Backend central (créditos, demos, pantallas, vinculación, tickets).
2. ✔ Panel web Owner + Revendedor (`/panel/`).
3. ✔ Web App cliente / modo Smart TV (`/tv/`).
4. ✔ App Android + Android TV (Kotlin + ExoPlayer, carpeta `android/`, compilada por GitHub Actions).
