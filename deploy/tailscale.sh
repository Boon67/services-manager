#!/usr/bin/env bash
# Put Services Manager on your Tailscale network with HTTPS.
#
#   ./deploy/tailscale.sh            # app reachable ONLY via https://<pi>.<tailnet>.ts.net
#   ./deploy/tailscale.sh --keep-lan # also keep http://<pi-lan-ip>:3000 on the local network
#
# Before running: create a free Tailscale account, and in the admin console
# (https://login.tailscale.com/admin/dns) enable MagicDNS and HTTPS Certificates.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$APP_DIR/web/.env.local"
KEEP_LAN=false
[[ "${1:-}" == "--keep-lan" ]] && KEEP_LAN=true
step() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

if ! command -v tailscale > /dev/null; then
  step "Installing Tailscale"
  curl -fsSL https://tailscale.com/install.sh | sh
fi

if ! tailscale status > /dev/null 2>&1; then
  step "Signing this Pi in to Tailscale — open the link it prints"
  sudo tailscale up --hostname=services
fi

step "Serving the app over HTTPS on your tailnet"
sudo tailscale serve --bg --https=443 http://127.0.0.1:3000

set_env() { # key value
  if grep -q "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"; else echo "$1=$2" >> "$ENV_FILE"; fi
}
set_env COOKIE_SECURE "$($KEEP_LAN && echo false || echo true)"
if $KEEP_LAN; then
  set_env HOSTNAME 0.0.0.0
else
  # Only Tailscale (on localhost) can reach the app now.
  set_env HOSTNAME 127.0.0.1
fi
sudo systemctl restart services-manager

URL="https://$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
sleep 3
if curl -fsS "$URL/api/health" > /dev/null; then
  step "Ready: $URL"
else
  echo "Couldn't reach $URL/api/health yet. Check that HTTPS Certificates are enabled in the Tailscale admin console, then: tailscale serve status" >&2
fi
echo
echo "Next: install Tailscale on each technician's phone, sign it in to your tailnet,"
echo "and enter $URL as the server in the Services Manager app."
$KEEP_LAN || echo "The LAN address (port 3000) is now closed; use $URL from every device."
