#!/usr/bin/env bash
# 每日备份到 COS（root cron 调用）。
# 安装：复制到 /data/project/RandomTouch/prod/shared/backup-cos.sh，chmod 700。
set -euo pipefail

ENV_FILE="${ENV_FILE:-/data/project/RandomTouch/prod/shared/.env}"
APP_DIR="${APP_DIR:-/data/project/RandomTouch/prod}"
export BACKUP_STATE_FILE="${BACKUP_STATE_FILE:-$APP_DIR/shared/.backup-binlog-state.json}"
export BACKUP_PREFIX="${BACKUP_PREFIX:-backups}"
export BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
export BACKUP_BINLOG_KEEP_DAYS="${BACKUP_BINLOG_KEEP_DAYS:-14}"

[ -f "$ENV_FILE" ] || { echo "缺少 $ENV_FILE"; exit 1; }
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

cd "$APP_DIR/current/server"
exec /usr/local/bin/node scripts/backup-cos.js
