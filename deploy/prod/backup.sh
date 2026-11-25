#!/usr/bin/env bash
# MySQL 每日备份（保留 14 天）。
# 复制到 /data/project/RandomTouch/prod/shared/backup.sh，chmod 700，然后 root cron 03:17：
#   17 3 * * * root ENV_FILE=/data/project/RandomTouch/prod/shared/.env /data/project/RandomTouch/prod/shared/backup.sh >> /data/project/RandomTouch/prod/logs/backup.log 2>&1
set -euo pipefail

ENV_FILE="${ENV_FILE:-/data/project/RandomTouch/prod/shared/.env}"
BACKUP_DIR="${BACKUP_DIR:-/data/project/RandomTouch/prod/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

[ -f "$ENV_FILE" ] || { echo "缺少 $ENV_FILE"; exit 1; }
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/db-$STAMP.sql.gz"

MYSQL_PWD="$DB_PASSWORD" mysqldump \
  --single-transaction --quick --default-character-set=utf8mb4 \
  -h"$DB_HOST" -P"$DB_PORT" -u"$DB_USER" "$DB_NAME" | gzip > "$OUT"

find "$BACKUP_DIR" -name 'db-*.sql.gz' -mtime +"$RETENTION_DAYS" -delete
echo "backup ok: $OUT"
