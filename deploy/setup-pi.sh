#!/usr/bin/env bash
# One-shot install / update for Services Manager on a Raspberry Pi (Debian/Raspberry Pi OS, arm64).
#
#   ./deploy/setup-pi.sh            # install everything, migrate, build, start (empty database)
#   ./deploy/setup-pi.sh --demo     # same, plus load the Apex HVAC demo data into an EMPTY database
#   ./deploy/setup-pi.sh --update   # after `git pull`: back up, npm install, migrate, rebuild, restart
#
# Safe to re-run. Never overwrites an existing web/.env.local or existing data.
# A fresh install starts empty: open the app in a browser to run the setup wizard.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB="$APP_DIR/web"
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

if ! $UPDATE; then
  step "Installing PostgreSQL and Node.js"
  sudo apt-get update -qq
  sudo apt-get install -y postgresql postgresql-contrib nodejs npm curl

  NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
  if (( NODE_MAJOR < 20 )); then
    echo "Node $(node -v) is too old for Next.js 16 (needs >= 20.9). Install a newer Node and re-run." >&2
    exit 1
  fi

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

if $UPDATE; then
  step "Backing up the database before updating"
  sudo "$APP_DIR/deploy/backup.sh"
fi

cd "$WEB"
step "Installing npm packages"
npm install --no-audit --no-fund

step "Applying database migrations"
npm run migrate

if $DEMO; then
  step "Loading demo data (note the demo password printed below)"
  npm run seed
fi

step "Building (this takes a few minutes on a Pi)"
npm run build

step "Installing systemd service and nightly backup timer"
for unit in services-manager.service services-manager-backup.service services-manager-backup.timer; do
  sed -e "s|@USER@|$USER|g" -e "s|@APP_DIR@|$APP_DIR|g" "$APP_DIR/deploy/$unit" \
    | sudo tee "/etc/systemd/system/$unit" > /dev/null
done
sudo systemctl daemon-reload
sudo systemctl enable services-manager
sudo systemctl enable --now services-manager-backup.timer
sudo systemctl restart services-manager

sleep 3
IP=$(hostname -I | awk '{print $1}')
if curl -fsS "http://localhost:3000/api/health" > /dev/null; then
  step "Running at http://$IP:3000  (logs: journalctl -u services-manager -f)"
  if ! $UPDATE && ! $DEMO; then
    echo "Open that address in a browser to run the setup wizard."
  fi
  if ! command -v tailscale > /dev/null || ! tailscale serve status 2>/dev/null | grep -q 3000; then
    echo "For secure access from technicians' phones, run: ./deploy/tailscale.sh"
  fi
else
  echo "Service did not respond yet — check: journalctl -u services-manager -n 50" >&2
fi
