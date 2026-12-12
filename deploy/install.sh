#!/usr/bin/env bash
# Instalación en Debian 13 (trixie) — netbook como servidor.
# Uso (desde la carpeta del proyecto):  sudo bash deploy/install.sh
# Se puede volver a ejecutar para actualizar el código: conserva .env y la base de datos.
set -euo pipefail
APP_DIR=/opt/iptv-backend
APP_USER=iptv
SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)"

[ "$(id -u)" -eq 0 ] || { echo "Ejecutá con sudo"; exit 1; }

PORT_APP=8090
echo "==> Verificando que el puerto $PORT_APP esté libre (ChaRTech usa 3000 y el Funnel 443 -> 8080)"
if ss -tlnH "sport = :$PORT_APP" | grep -q . && ! systemctl is-active --quiet iptv-backend; then
  echo "!! El puerto $PORT_APP ya está en uso por otro programa. No sigo para no afectarlo:"; ss -tlnp "sport = :$PORT_APP"; exit 1
fi

echo "==> Paquetes del sistema"
apt-get update -q
apt-get install -y -q postgresql redis-server openssl rsync curl ca-certificates cron
# Node: si ya hay Node >= 20 con npm (por ejemplo NodeSource), se usa ese; si no, el de Debian.
if command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ]; then
  echo "    Node $(node -v) ya instalado, se usa ese"
else
  apt-get install -y -q nodejs npm
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 20 ] || { echo "Se necesita Node.js 20 o superior"; exit 1; }

echo "==> Netbook: no suspender al cerrar la tapa ni por inactividad"
mkdir -p /etc/systemd/logind.conf.d
cat > /etc/systemd/logind.conf.d/netbook-server.conf <<'CONF'
[Login]
HandleLidSwitch=ignore
HandleLidSwitchExternalPower=ignore
HandleLidSwitchDocked=ignore
IdleAction=ignore
CONF
systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null

echo "==> Memoria de intercambio (swap de 1 GB) para que un pico no afecte a ChaRTech"
if [ "$(swapon --noheadings | wc -l)" -eq 0 ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo 'vm.swappiness=10' > /etc/sysctl.d/90-iptv-swap.conf && sysctl -q -p /etc/sysctl.d/90-iptv-swap.conf
else
  echo "   Ya hay swap, no se toca."
fi

echo "==> Redis: solo local y con memoria acotada"
REDIS_CONF=/etc/redis/redis.conf
if ! grep -q '^# iptv-backend' "$REDIS_CONF"; then
  cat >> "$REDIS_CONF" <<'CONF'
# iptv-backend
bind 127.0.0.1 -::1
maxmemory 64mb
maxmemory-policy volatile-lru
CONF
fi
systemctl enable --now redis-server >/dev/null
systemctl restart redis-server

echo "==> Usuario de sistema y código"
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$APP_DIR"
rsync -a --delete --exclude node_modules --exclude .env --exclude .git --exclude apk --exclude android "$SRC_DIR"/ "$APP_DIR"/
cd "$APP_DIR"
npm ci --omit=dev --no-audit --no-fund

echo "==> Base de datos y secretos"
systemctl enable --now postgresql >/dev/null
if [ ! -f "$APP_DIR/.env" ]; then
  DB_PASS=$(openssl rand -hex 16)
  runuser -u postgres -- psql -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='iptv') THEN
    ALTER ROLE iptv WITH LOGIN PASSWORD '${DB_PASS}';
  ELSE
    CREATE ROLE iptv WITH LOGIN PASSWORD '${DB_PASS}';
  END IF;
END \$\$;
SQL
  runuser -u postgres -- psql -tAc "select 1 from pg_database where datname='iptv'" | grep -q 1 || runuser -u postgres -- createdb -O iptv iptv
  cp .env.example .env
  sed -i "s#^DATABASE_URL=.*#DATABASE_URL=postgres://iptv:${DB_PASS}@127.0.0.1:5432/iptv#" .env
  sed -i "s#^JWT_SECRET=.*#JWT_SECRET=$(openssl rand -hex 32)#" .env
  sed -i "s#^INTERNAL_API_KEY=.*#INTERNAL_API_KEY=$(openssl rand -hex 24)#" .env
  echo "   .env creado (puerto 8090, URL pública https://astraltv.dpdns.org). Editá PUBLIC_BASE_URL, CORS_ORIGINS y Mercado Pago en $APP_DIR/.env"
fi
chown -R root:"$APP_USER" "$APP_DIR"
mkdir -p "$APP_DIR/apk"
chown -R "$APP_USER":"$APP_USER" "$APP_DIR/apk"
chmod 640 "$APP_DIR/.env"
runuser -u "$APP_USER" -- node --env-file="$APP_DIR/.env" scripts/migrate.js

echo "==> Servicio systemd"
install -m 644 deploy/iptv-backend.service /etc/systemd/system/iptv-backend.service
systemctl daemon-reload
systemctl enable iptv-backend >/dev/null
systemctl restart iptv-backend

echo "==> Backups diarios (03:30, se guardan 14 días en /var/backups/iptv)"
install -m 750 deploy/backup.sh /usr/local/bin/iptv-backup
echo '30 3 * * * root /usr/local/bin/iptv-backup >/var/log/iptv-backup.log 2>&1' > /etc/cron.d/iptv-backup

OK_HEALTH=0
for _ in $(seq 1 10); do
  if curl -fsS http://127.0.0.1:$PORT_APP/api/health >/dev/null 2>&1; then OK_HEALTH=1; break; fi
  sleep 1
done
if [ "$OK_HEALTH" -eq 1 ]; then echo "==> Backend funcionando en http://127.0.0.1:$PORT_APP"; else echo "!! El backend no respondió: journalctl -u iptv-backend -n 50"; fi
cat <<'MSG'

Próximos pasos:
  1. Crear tu usuario Owner:  cd /opt/iptv-backend && sudo -u iptv npm run create-owner -- <usuario> <clave>
  2. Publicarlo en Internet (sin tocar ChaRTech):  sudo tailscale funnel --bg --https=8443 http://127.0.0.1:8090
     Ver deploy/TAILSCALE_FUNNEL.md
  3. Clave para Sim (secreto IPTV_INTERNAL_API_KEY):  sudo grep INTERNAL_API_KEY /opt/iptv-backend/.env
  4. Reiniciá la netbook una vez para que tome la configuración de la tapa.
MSG
