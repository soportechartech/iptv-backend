#!/usr/bin/env bash
# Backup diario de PostgreSQL. Copiá /var/backups/iptv fuera de la netbook (Drive, otro equipo) cada tanto.
set -euo pipefail
DIR=/var/backups/iptv
mkdir -p "$DIR"
FILE="$DIR/iptv-$(date +%F-%H%M).sql.gz"
runuser -u postgres -- pg_dump --no-owner iptv | gzip -9 > "$FILE"
find "$DIR" -name 'iptv-*.sql.gz' -mtime +14 -delete
echo "Backup OK: $FILE ($(du -h "$FILE" | cut -f1))"
# Restaurar:  gunzip -c archivo.sql.gz | sudo -u postgres psql iptv
