#!/usr/bin/env bash
# One-shot install / update for Services Manager on a Raspberry Pi (Debian/Raspberry Pi OS, arm64).
#
#   ./deploy/setup-pi.sh            # install everything, migrate, build, start (empty database)
#   ./deploy/setup-pi.sh --demo     # same, plus load the Apex HVAC demo data into an EMPTY database
#   ./deploy/setup-pi.sh --update   # after `git pull`: back up, build, migrate, switch, health-check
#
# Updates are safe to interrupt: each build goes into releases/<time>/ and the
# service runs from the `current` symlink, so the running app is untouched until
# the new build is complete. If the new release doesn't pass its health check,
# the previous release is switched back in automatically.
#
# Safe to re-run. Never overwrites an existing web/.env.local or existing data.
# A fresh install starts empty: open the app in a browser to run the setup wizard.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB="$APP_DIR/web"
RELEASES="$APP_DIR/releases"
CURRENT="$APP_DIR/current"
KEEP_RELEASES=3
KEEP_PRE_UPDATE=5
ENV_FILE="$WEB/.env.local"
DB_NAME=services_manager
DB_USER=services_manager
UPDATE=false
DEMO=false
for arg in "$@"; do
  case "$arg" in
    --update) UPDATE=true ;;
    --demo) DEMO=true ;;
    *) echo "Unknown option: $arg" >&2; exit 1 ;;
  esac
done

step() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

# Node.js 22 LTS from NodeSource (the official Node.js packages; Debian ships 20).
# Runs on install and on --update, so existing Pis are upgraded too. The update
# rebuilds node_modules, because native modules (sharp) are built per Node version.
NODE_WANT=22
ensure_node() {
  local have
  have=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
  (( have >= NODE_WANT )) && return 0
  step "Installing Node.js $NODE_WANT LTS (found: $(node -v 2>/dev/null || echo none))"
  sudo apt-get update -qq
  sudo apt-get install -y ca-certificates curl gnupg
  sudo install -d -m 755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
    | sudo gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_$NODE_WANT.x nodistro main" \
    | sudo tee /etc/apt/sources.list.d/nodesource.list > /dev/null
  # Prefer NodeSource's nodejs over Debian's, which would otherwise win on version epoch.
  printf 'Package: nodejs\nPin: origin deb.nodesource.com\nPin-Priority: 1001\n' \
    | sudo tee /etc/apt/preferences.d/nodesource > /dev/null
  sudo apt-get update -qq
  # NodeSource's nodejs bundles npm; Debian's separate npm package conflicts with it.
  if dpkg -s npm > /dev/null 2>&1; then sudo apt-get remove -y npm; fi
  sudo apt-get install -y nodejs
  hash -r
  have=$(node -p 'process.versions.node.split(".")[0]')
  (( have >= NODE_WANT )) || { echo "Node $NODE_WANT install failed (have $(node -v))." >&2; exit 1; }
  echo "  now $(node -v), npm $(npm -v)"
  rm -rf "$WEB/node_modules"
}

if ! $UPDATE; then
  step "Installing PostgreSQL"
  sudo apt-get update -qq
  sudo apt-get install -y postgresql postgresql-contrib curl openssl
fi
ensure_node

if ! $UPDATE; then

  if [[ ! -f "$ENV_FILE" ]]; then
    step "Creating database role and $ENV_FILE"
    DB_PASS=$(openssl rand -hex 24)
    if sudo -u postgres psql -tAc "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'" | grep -q 1; then
      sudo -u postgres psql -q -c "ALTER ROLE $DB_USER WITH LOGIN PASSWORD '$DB_PASS'"
    else
      sudo -u postgres psql -q -c "CREATE ROLE $DB_USER WITH LOGIN PASSWORD '$DB_PASS'"
    fi
    umask 077
    cat > "$ENV_FILE" <<ENV
DATABASE_URL=postgres://$DB_USER:$DB_PASS@localhost:5432/$DB_NAME
PORT=3000
HOSTNAME=0.0.0.0
SM_BACKUP_DIR=/var/lib/services-manager/backups
SM_PHOTO_DIR=/var/lib/services-manager/photos
ENV
    umask 022
  fi

  if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'" | grep -q 1; then
    step "Creating database $DB_NAME"
    sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
  fi
  # Extensions used by the schema (btree_gist for the double-booking constraint).
  sudo -u postgres psql -q -d "$DB_NAME" -c 'CREATE EXTENSION IF NOT EXISTS btree_gist; CREATE EXTENSION IF NOT EXISTS "uuid-ossp";'
fi

step "Applying system configuration"
# Postgres only on localhost (the Debian default, made explicit).
PG_CONF_DIR=$(ls -d /etc/postgresql/*/main/conf.d | tail -1)
if ! grep -qs "listen_addresses = 'localhost'" "$PG_CONF_DIR/services-manager.conf"; then
  echo "listen_addresses = 'localhost'" | sudo tee "$PG_CONF_DIR/services-manager.conf" > /dev/null
  sudo systemctl restart postgresql
fi
sudo systemctl enable --now postgresql
# Cap journald so logs can't fill the SD card.
if [[ ! -f /etc/systemd/journald.conf.d/services-manager.conf ]]; then
  sudo install -d /etc/systemd/journald.conf.d
  printf '[Journal]\nSystemMaxUse=200M\nMaxRetentionSec=1month\n' | sudo tee /etc/systemd/journald.conf.d/services-manager.conf > /dev/null
  sudo systemctl restart systemd-journald
fi

# App-managed backups (Backups page) and uploaded photos: app-owned folders, paths in .env.local.
# Keep both on the same filesystem — backups snapshot photos with hard links.
BACKUP_DIR=/var/lib/services-manager/backups
PHOTO_DIR=/var/lib/services-manager/photos
sudo install -d -m 700 -o "$USER" -g "$USER" /var/lib/services-manager "$BACKUP_DIR" "$PHOTO_DIR"
if [[ -f "$ENV_FILE" ]] && ! grep -q '^SM_BACKUP_DIR=' "$ENV_FILE"; then
  echo "SM_BACKUP_DIR=$BACKUP_DIR" >> "$ENV_FILE"
fi
if [[ -f "$ENV_FILE" ]] && ! grep -q '^SM_PHOTO_DIR=' "$ENV_FILE"; then
  echo "SM_PHOTO_DIR=$PHOTO_DIR" >> "$ENV_FILE"
fi
# Key that encrypts stored credentials (SMTP password, offsite keys). If the app
# already created a key file, adopt it so existing encrypted values stay readable.
if [[ -f "$ENV_FILE" ]] && ! grep -q '^SM_SECRET_KEY=' "$ENV_FILE"; then
  KEY_FILE=/var/lib/services-manager/secret.key
  if [[ -s "$KEY_FILE" ]]; then KEY="$(tr -d '\n' < "$KEY_FILE")"; else KEY="$(openssl rand -base64 32)"; fi
  echo "SM_SECRET_KEY=$KEY" >> "$ENV_FILE"
  echo "  added SM_SECRET_KEY to $ENV_FILE — it is also needed to read saved email/offsite passwords after a restore"
fi

if $UPDATE; then
  step "Backing up the database before updating"
  # Plain pg_dump (works even before new migrations); listed on the Backups page as "Before update".
  PRE="$BACKUP_DIR/services_manager_$(date -u +%Y%m%d_%H%M%S)_pre_update.dump"
  sudo -u postgres pg_dump -Fc -Z 6 -d "$DB_NAME" | sudo tee "$PRE" > /dev/null
  sudo chown "$USER:$USER" "$PRE" && sudo chmod 600 "$PRE"
  pg_restore --list "$PRE" > /dev/null && echo "  saved $PRE"
  cp -al "$PHOTO_DIR" "${PRE%.dump}.photos" && echo "  photos snapshot ${PRE%.dump}.photos"
  # Keep only the newest few pre-update backups (each is a full dump).
  ls -1t "$BACKUP_DIR"/*_pre_update.dump 2>/dev/null | tail -n +$((KEEP_PRE_UPDATE + 1)) | while read -r old; do
    rm -rf -- "$old" "${old%.dump}.photos" && echo "  removed old $(basename "$old")"
  done
fi

cd "$WEB"
step "Installing npm packages"
npm ci --no-audit --no-fund

step "Building (this takes a few minutes on a Pi) — the running app is not affected"
npm run build
NEW="$RELEASES/$(date -u +%Y%m%d_%H%M%S)"
mkdir -p "$RELEASES"
cp -a "$WEB/.next/standalone" "$NEW"
cp "$WEB/scripts/client-ip.cjs" "$NEW/client-ip.cjs"
git -C "$APP_DIR" rev-parse --short HEAD > "$NEW/REVISION" 2>/dev/null || true
PREVIOUS="$(readlink -f "$CURRENT" 2>/dev/null || true)"

step "Installing systemd units"
for unit in services-manager.service services-manager-backup.service services-manager-backup.timer services-manager-notify@.service; do
  sed -e "s|@USER@|$USER|g" -e "s|@APP_DIR@|$APP_DIR|g" "$APP_DIR/deploy/$unit" \
    | sudo tee "/etc/systemd/system/$unit" > /dev/null
done
sudo systemctl daemon-reload

step "Applying database migrations"
# Stop first so the old code never runs against a half-migrated database.
$UPDATE && sudo systemctl stop services-manager
if ! npm run migrate; then
  echo "Migrations failed. The previous version is being restarted; the database is as it was before the failed migration step." >&2
  $UPDATE && sudo systemctl start services-manager
  exit 1
fi

if $DEMO; then
  step "Loading demo data (note the demo password printed below)"
  npm run seed
fi

step "Starting the new release"
ln -sfn "$NEW" "$CURRENT.tmp" && mv -T "$CURRENT.tmp" "$CURRENT"
sudo systemctl enable services-manager
sudo systemctl enable --now services-manager-backup.timer
sudo systemctl restart services-manager-backup.timer
sudo systemctl restart services-manager

healthy() {
  for _ in $(seq 1 30); do
    curl -fsS "http://localhost:3000/api/health" > /dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}
if ! healthy; then
  echo "The new release did not pass its health check." >&2
  if [[ -n "$PREVIOUS" && -d "$PREVIOUS" ]]; then
    echo "Switching back to the previous release ($(basename "$PREVIOUS"))." >&2
    ln -sfn "$PREVIOUS" "$CURRENT.tmp" && mv -T "$CURRENT.tmp" "$CURRENT"
    sudo systemctl restart services-manager
    healthy && echo "Previous release is running again." >&2
    [[ -n "${PRE:-}" ]] && echo "Database migrations from this update were applied; if the old version misbehaves, restore the pre-update backup: sudo ./deploy/restore.sh $PRE" >&2
  fi
  echo "Logs: journalctl -u services-manager -n 80" >&2
  exit 1
fi

# Prune old releases (never the one now running).
ls -1d "$RELEASES"/*/ 2>/dev/null | sort | head -n -$KEEP_RELEASES | while read -r old; do
  [[ "$(readlink -f "$old")" == "$(readlink -f "$CURRENT")" ]] || rm -rf -- "$old"
done
if sudo sh -c "ls /var/backups/services-manager/*.dump" > /dev/null 2>&1; then
  echo "Note: backups from before this version are still in /var/backups/services-manager (not shown on the Backups page)."
fi

IP=$(hostname -I | awk '{print $1}')
step "Running at http://$IP:3000 — release $(basename "$NEW")  (logs: journalctl -u services-manager -f)"
if ! $UPDATE && ! $DEMO; then
  echo "Open that address in a browser to run the setup wizard."
fi
if ! command -v tailscale > /dev/null || ! tailscale serve status 2>/dev/null | grep -q 3000; then
  echo "For secure access from technicians' phones, run: ./deploy/tailscale.sh"
fi
