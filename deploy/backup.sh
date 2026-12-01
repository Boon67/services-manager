#!/usr/bin/env bash
# Make a database backup now. It appears on the web console's Backups page.
#   ./deploy/backup.sh               # as the app user, or with sudo
#   ./deploy/backup.sh PRE_UPDATE    # tag the backup (MANUAL / PRE_UPDATE / PRE_RESTORE)
#
# Schedules are managed on the Backups page; the timer runs `npm run backup -- --scheduled`.
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER="$(stat -c %U "$APP_DIR/web")"
KIND="${1:-MANUAL}"
cd "$APP_DIR/web"
if [[ $EUID -eq 0 && "$APP_USER" != root ]]; then
  exec sudo -u "$APP_USER" npm run -s backup -- --kind="$KIND"
fi
exec npm run -s backup -- --kind="$KIND"
