#!/usr/bin/env bash
# Restore the database from a backup made by backup.sh. REPLACES ALL CURRENT DATA.
#   sudo ./deploy/restore.sh /var/backups/services-manager/services_manager_YYYY-MM-DD_HHMMSS.dump
set -euo pipefail

FILE="${1:-}"
DB_NAME="${DB_NAME:-services_manager}"
DB_OWNER="${DB_OWNER:-services_manager}"
[[ $EUID -eq 0 ]] || { echo "Run with sudo." >&2; exit 1; }
[[ -f "$FILE" ]] || { echo "Usage: sudo $0 <backup.dump>" >&2; ls -1t /var/backups/services-manager/*.dump 2>/dev/null | head -5 | sed 's/^/  /'; exit 1; }
sudo -u postgres pg_restore --list "$FILE" > /dev/null || { echo "$FILE is not a valid backup." >&2; exit 1; }

echo "This will REPLACE ALL DATA in '$DB_NAME' with the contents of:"
echo "  $FILE"
read -r -p "Type RESTORE to continue: " answer
[[ "$answer" == "RESTORE" ]] || { echo "Cancelled."; exit 1; }

# Safety net: snapshot what's there now before overwriting it.
BACKUP_DIR=/var/backups/services-manager "$(dirname "$0")/backup.sh" || echo "warning: pre-restore backup failed" >&2

systemctl stop services-manager
trap 'systemctl start services-manager' EXIT
sudo -u postgres psql -q -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB_NAME' AND pid <> pg_backend_pid();" > /dev/null
sudo -u postgres dropdb --if-exists "$DB_NAME"
sudo -u postgres createdb -O "$DB_OWNER" "$DB_NAME"
sudo -u postgres pg_restore --no-owner --role="$DB_OWNER" -d "$DB_NAME" "$FILE"
sudo -u postgres psql -q -d "$DB_NAME" -c "GRANT ALL ON ALL TABLES IN SCHEMA public TO $DB_OWNER; GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO $DB_OWNER;"
echo "Restore complete. Starting the app…"
