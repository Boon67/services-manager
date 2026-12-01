#!/usr/bin/env bash
# Nightly database backup. Run by services-manager-backup.service (as root) or by hand:
#   sudo systemctl start services-manager-backup
# Writes a compressed custom-format dump (restore with deploy/restore.sh) and keeps
# the newest $KEEP_DAYS days.
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/services-manager}"
KEEP_DAYS="${KEEP_DAYS:-14}"
DB_NAME="${DB_NAME:-services_manager}"
STAMP="$(date +%Y-%m-%d_%H%M%S)"
OUT="$BACKUP_DIR/services_manager_$STAMP.dump"

install -d -m 700 -o postgres -g postgres "$BACKUP_DIR"
# Write to a temp name first so a half-written file never looks like a good backup.
sudo -u postgres pg_dump -Fc -Z 6 -d "$DB_NAME" -f "$OUT.partial"
# A valid dump has a table of contents; an empty or corrupt one doesn't.
if ! sudo -u postgres pg_restore --list "$OUT.partial" > /dev/null 2>&1; then
  echo "backup FAILED: $OUT.partial is not a readable dump" >&2
  rm -f "$OUT.partial"
  exit 1
fi
mv "$OUT.partial" "$OUT"
chmod 600 "$OUT"

find "$BACKUP_DIR" -name 'services_manager_*.dump' -type f -mtime +"$((KEEP_DAYS - 1))" -delete
echo "backup ok: $OUT ($(du -h "$OUT" | cut -f1)); $(ls "$BACKUP_DIR"/services_manager_*.dump | wc -l) kept"
