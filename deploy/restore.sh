#!/usr/bin/env bash
# Restore the database (and photos) from a backup. REPLACES ALL CURRENT DATA.
#   sudo ./deploy/restore.sh /var/lib/services-manager/backups/services_manager_YYYYMMDD_HHMMSS_<kind>.dump [photos.tar]
# Photos come from the backup's "<name>.photos" folder next to the dump, or from a
# downloaded "<name>_photos.tar" given as the second argument. Without either, the
# current photos are left as they are.
# Backups can be listed and downloaded on the web console's Backups page. To restore
# downloaded files, copy them back to the server first (any path works).
set -euo pipefail

FILE="${1:-}"
PHOTO_TAR="${2:-}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER="$(stat -c %U "$APP_DIR/web")"
BACKUP_DIR="$(grep -E '^SM_BACKUP_DIR=' "$APP_DIR/web/.env.local" 2>/dev/null | cut -d= -f2- || true)"
BACKUP_DIR="${BACKUP_DIR:-/var/lib/services-manager/backups}"
PHOTO_DIR="$(grep -E '^SM_PHOTO_DIR=' "$APP_DIR/web/.env.local" 2>/dev/null | cut -d= -f2- || true)"
PHOTO_DIR="${PHOTO_DIR:-/var/lib/services-manager/photos}"
DB_NAME="${DB_NAME:-services_manager}"
DB_OWNER="${DB_OWNER:-services_manager}"

[[ $EUID -eq 0 ]] || { echo "Run with sudo." >&2; exit 1; }
# These end up in SQL and shell commands; allow plain identifiers only.
for ident in "$DB_NAME" "$DB_OWNER"; do
  [[ "$ident" =~ ^[a-z_][a-z0-9_]{0,62}$ ]] || { echo "Invalid database name/owner: $ident" >&2; exit 1; }
done
[[ "$PHOTO_DIR" == /* && "$PHOTO_DIR" != "/" ]] || { echo "SM_PHOTO_DIR must be an absolute path." >&2; exit 1; }
if [[ ! -f "$FILE" ]]; then
  echo "Usage: sudo $0 <backup.dump>" >&2
  echo "Newest backups:" >&2
  ls -1t "$BACKUP_DIR"/*.dump /var/backups/services-manager/*.dump 2>/dev/null | head -8 | sed 's/^/  /' >&2
  exit 1
fi
# Root opens the file and pipes it, so the postgres user doesn't need access to the folder.
pg_restore --list < "$FILE" > /dev/null || { echo "$FILE is not a valid backup." >&2; exit 1; }

# Photo files are always <uuid>.jpg or <uuid>_t.jpg. Anything else (paths with
# "/" or "..", symlinks, devices) is refused: this runs as root.
PHOTO_NAME_RE='^(\./)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(_t)?\.jpg$'
check_photo_tar() {
  local listing
  listing="$(tar -tvf "$1")" || return 1
  # Regular files only ("-" type), plus the archive's own "./" entry.
  if grep -Ev '^-' <<< "$listing" | grep -Ev '^d.* \./?$' | grep -q .; then return 1; fi
  if tar -tf "$1" | grep -Ev '^\./?$' | grep -Evq "$PHOTO_NAME_RE"; then return 1; fi
}
check_photo_dir() {
  [[ -z "$(find "$1" -mindepth 1 ! -type f -print -quit)" ]] || return 1
  ! find "$1" -mindepth 1 -printf '%P\n' | grep -Evq "$PHOTO_NAME_RE"
}

PHOTO_SRC=""
if [[ -n "$PHOTO_TAR" ]]; then
  [[ -f "$PHOTO_TAR" ]] || { echo "$PHOTO_TAR not found." >&2; exit 1; }
  check_photo_tar "$PHOTO_TAR" || { echo "$PHOTO_TAR is not a Services Manager photos archive (unexpected or unsafe entries)." >&2; exit 1; }
  PHOTO_SRC="$PHOTO_TAR"
elif [[ -d "${FILE%.dump}.photos" ]]; then
  check_photo_dir "${FILE%.dump}.photos" || { echo "${FILE%.dump}.photos contains unexpected files; refusing to restore it." >&2; exit 1; }
  PHOTO_SRC="${FILE%.dump}.photos"
fi

echo "This will REPLACE ALL DATA in '$DB_NAME' with the contents of:"
echo "  $FILE"
if [[ -n "$PHOTO_SRC" ]]; then echo "and replace all photos with: $PHOTO_SRC"; else echo "(no photo snapshot found — current photos are kept)"; fi
read -r -p "Type RESTORE to continue: " answer
[[ "$answer" == "RESTORE" ]] || { echo "Cancelled."; exit 1; }

echo "Taking a safety backup of the current data first…"
install -d -m 700 -o "$APP_USER" -g "$APP_USER" "$BACKUP_DIR"
SAFETY="$BACKUP_DIR/services_manager_$(date -u +%Y%m%d_%H%M%S)_pre_restore.dump"
sudo -u postgres pg_dump -Fc -Z 6 -d "$DB_NAME" > "$SAFETY"
chown "$APP_USER:$APP_USER" "$SAFETY"; chmod 600 "$SAFETY"
echo "  saved $SAFETY"
if [[ -d "$PHOTO_DIR" ]]; then
  cp -al "$PHOTO_DIR" "${SAFETY%.dump}.photos" && chown -R "$APP_USER:$APP_USER" "${SAFETY%.dump}.photos"
  echo "  saved current photos to ${SAFETY%.dump}.photos"
fi

# Restore into a scratch database first. The live database is only replaced
# once the restore has fully succeeded, so a bad or truncated file can't leave
# you with nothing.
STAGING="${DB_NAME}_restoring"
echo "Loading the backup into a staging database…"
sudo -u postgres dropdb --if-exists "$STAGING"
sudo -u postgres createdb -O "$DB_OWNER" "$STAGING"
if ! sudo -u postgres pg_restore --no-owner --role="$DB_OWNER" --exit-on-error -d "$STAGING" < "$FILE"; then
  sudo -u postgres dropdb --if-exists "$STAGING"
  echo "The backup could not be restored; your current data is unchanged." >&2
  exit 1
fi
sudo -u postgres psql -q -d "$STAGING" -c "GRANT ALL ON ALL TABLES IN SCHEMA public TO $DB_OWNER; GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO $DB_OWNER;"

systemctl stop services-manager
trap 'systemctl start services-manager' EXIT
sudo -u postgres psql -q -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('$DB_NAME', '$STAGING') AND pid <> pg_backend_pid();" > /dev/null
sudo -u postgres dropdb --if-exists "$DB_NAME"
sudo -u postgres psql -q -c "ALTER DATABASE $STAGING RENAME TO $DB_NAME;"

# A backup from an older version needs this version's migrations.
echo "Bringing the restored database up to date…"
(cd "$APP_DIR/web" && sudo -u "$APP_USER" npm run -s migrate)
if [[ -n "$PHOTO_SRC" ]]; then
  NEW="$PHOTO_DIR.restoring"
  rm -rf "$NEW"; install -d -m 700 -o "$APP_USER" -g "$APP_USER" "$NEW"
  if [[ -d "$PHOTO_SRC" ]]; then cp -al "$PHOTO_SRC/." "$NEW/"
  else tar -xf "$PHOTO_SRC" -C "$NEW" --no-same-owner --no-same-permissions --no-overwrite-dir; fi
  chown -R "$APP_USER:$APP_USER" "$NEW"
  rm -rf "$PHOTO_DIR"; mv "$NEW" "$PHOTO_DIR"
  echo "Photos restored ($(find "$PHOTO_DIR" -name '*_t.jpg' | wc -l) photos)."
fi
echo "Restore complete. Starting the app…"
