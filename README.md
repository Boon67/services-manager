# Services Manager

Field service management for a residential and light-commercial HVAC company — dispatch, scheduling, customers and equipment, maintenance agreements, signed work orders, invoicing and payments — with a technician mobile app.

It is a **single-company, self-hosted** application: one Raspberry Pi in your office runs the web app and its PostgreSQL database, and Tailscale gives your office and technicians secure HTTPS access from anywhere.

## What it does

| Persona | Platform | Capabilities |
|---------|----------|-------------|
| **Owner** | Web | Everything below, plus users, company settings and the audit log |
| **Office manager** | Web | Invoicing, recording and voiding payments, maintenance agreements and tiers, price book, dashboard and reports |
| **Dispatcher** | Web | Customers, locations and equipment; create, assign, reschedule and cancel jobs; calendar |
| **Technician** | Flutter app (iOS/Android) | Daily job list, status updates, work orders with customer signature, notes and photos, equipment records |

## Architecture

```
┌──────────────────────── Raspberry Pi ────────────────────────┐
│  tailscale serve  ──HTTPS──▶  Next.js (127.0.0.1:3000)        │
│  (https://services.<tailnet>.ts.net)      │                   │
│                                           ▼                   │
│                              PostgreSQL 17 (localhost only)   │
│  systemd: services-manager.service, nightly backup timer      │
└───────────────────────────────▲──────────────────────────────┘
                                │ Tailscale (WireGuard), no open router ports
                  ┌─────────────┴─────────────┐
            Office browsers             Technician phones
```

- **Web console + API**: Next.js 16, React Query, shadcn/ui, Tailwind CSS, Recharts
- **Mobile app**: Flutter (Dart)
- **Database**: PostgreSQL with ACID transactions and a GIST exclusion constraint that makes double-booking a technician impossible
- **Auth**: username/password (scrypt hashes) → opaque session tokens stored hashed in `sessions`; httpOnly cookie for browsers, `Authorization: Bearer` for the app; 30-day sliding sessions
- **Access**: Tailscale HTTPS; the app listens on localhost only

## Installing

Tested on a Raspberry Pi 5 (8 GB) running Debian 13 "trixie" arm64. A Pi 4 with 4 GB+ also works; the build is the heaviest step. Use a good SD card or, better, an SSD.

```bash
git clone https://github.com/Boon67/services-manager ~/code/services-manager
cd ~/code/services-manager
./deploy/setup-pi.sh
```

The script:
1. installs PostgreSQL from apt and Node.js 22 LTS from NodeSource (the official Node.js packages), and keeps Postgres on localhost
2. creates the `services_manager` database and role with a random password, written to `web/.env.local` (mode 600)
3. creates the schema and runs the migrations
4. builds the app
5. installs and starts `services-manager.service` and the backup scheduler timer
6. caps the system journal at 200 MB

Then open `http://<pi-ip>:3000`. **The first visit runs the setup wizard**, which asks for your company details and creates the owner account. Next, follow the in-app **Help → Getting started checklist**.

> Want to try it with sample data first? `./deploy/setup-pi.sh --demo` loads the "Apex HVAC" demo company into an empty database (it prints the shared demo password). Demo data is refused on a database that already has a company.

### Remote access with Tailscale

1. Create a Tailscale account. In its admin console, under DNS, enable **MagicDNS** and **HTTPS Certificates**.
2. On the Pi, run `./deploy/tailscale.sh`.

This signs the Pi in as `services`, serves the app at `https://services.<your-tailnet>.ts.net`, makes the app listen on localhost only, and enables Secure cookies. Use `--keep-lan` if you also want `http://<pi-ip>:3000` to keep working on the office network.

For each technician: install Tailscale on the phone, sign it in to your tailnet, then sign in to the Services Manager app with that HTTPS address. In-app help: **Help → Setting up a technician's phone**.

### Updating
```bash
cd ~/code/services-manager
git pull && ./deploy/setup-pi.sh --update
```
`--update` backs up the database and photos first, then builds the new version into `releases/<time>/` while the old one keeps running. It then stops the app, migrates, switches the `current` symlink and health-checks the new release. If the check fails, it switches back to the previous release automatically and tells you how to restore the pre-update backup if needed. The last 3 releases and 5 pre-update backups are kept. If the Pi has an older Node.js, the update first installs Node.js 22 LTS from NodeSource and reinstalls packages for it.

## Operating

| Task | Command |
|------|---------|
| Status / restart | `sudo systemctl status services-manager` / `sudo systemctl restart services-manager` |
| Logs (JSON lines) | `journalctl -u services-manager -f` |
| Health check | `curl http://127.0.0.1:3000/api/health` → `{"ok":true}` |
| Back up now | **Backups → Back up now**, or `cd web && npm run backup` |
| List backups | **Backups** page, or `cd web && npm run backup -- --list` |
| Scheduler log | `journalctl -u services-manager-backup -n 20` |
| Restore | `sudo ./deploy/restore.sh /var/lib/services-manager/backups/<file>.dump` |
| Offsite copies | `cd web && npm run offsite -- status \| test \| run \| list \| fetch latest` |
| Problems needing attention | `cd web && npm run alert -- --status` |
| Recover onto a new Pi | [docs/DISASTER_RECOVERY.md](docs/DISASTER_RECOVERY.md) |

### Backups
Owners manage backups on the **Backups** page (Admin section of the menu):
- **Schedule:** every 6 or 12 hours, daily or weekly, at a chosen time in the company time zone. You also choose how many scheduled backups to keep (default: daily at 02:30, keep 14). The page shows the next run, the last result and disk usage.
- **Back up now**, plus **Download** and **Delete** for any backup. Downloads stream the `.dump` file to your computer and are recorded in the audit log.
- **Restoring** is done on the server. It replaces all data, so it is deliberately not a button: `restore.sh` asks you to type `RESTORE`, takes a safety backup first, stops the app, restores and restarts it. To restore a downloaded file, copy it back to the Pi first.

How it works: the app's own database role runs `pg_dump -Fc` into `/var/lib/services-manager/backups` (app-owned, mode 700; set with `SM_BACKUP_DIR`). Each dump is checked with `pg_restore --list` before it is kept. A systemd timer runs `npm run backup -- --scheduled` every 15 minutes, which backs up only when the schedule says one is due (a failed attempt is retried after an hour). Scheduled backups beyond the keep count are pruned; manual, pre-update and pre-restore backups are kept until you delete them. `setup-pi.sh --update` always takes a pre-update backup first.

**Offsite copies** (Backups → Offsite copy) send each backup to an S3-compatible bucket (Backblaze B2, AWS S3, Wasabi, Cloudflare R2) or a USB drive under `/media` or `/mnt`. Everything sent is encrypted with AES-256-GCM, using a key derived (scrypt) from a passphrase the owner chooses and keeps. Photos are uploaded once and shared between copies. A dump is uploaded last, so its presence marks a complete copy. Retention keeps the newest N copies and deletes photos no kept copy refers to. Runs from the same 15-minute timer (after every backup, daily or weekly) or on demand. Recovery needs only the storage login and the passphrase: see [docs/DISASTER_RECOVERY.md](docs/DISASTER_RECOVERY.md).

> Without an offsite copy, backups protect against mistakes and bad updates, not against losing the Pi. The app shows a warning banner until one is set up.

### Alerts
The 15-minute timer also runs a health check: backups recent, offsite copies recent, email configured, disk space. Problems show as a banner for owners and office managers. Errors are emailed to the owner (Settings → Alerts), at most daily per problem, with a note when resolved. If the app or backup job crashes, systemd's `OnFailure` hook emails too. An optional **heartbeat URL** (e.g. healthchecks.io) is pinged every check, with `/fail` appended while there's an error, so you also hear about it if the Pi loses power.

## User management

Owners manage sign-ins under **Users**:
- **Add a user.** A temporary password is shown once, and the user must change it at first sign-in.
- **Change a role.** Technicians join and leave the dispatch roster automatically.
- **Deactivate or reactivate.** Deactivating ends the user's sessions immediately.
- **Reset a password.** This also signs the user out everywhere.
- **Sign a user out on all devices.**

Guardrails: you can't demote or deactivate yourself, and there is always at least one active owner. Everyone can change their own password under **Account** (minimum 10 characters). Doing so signs out their other devices.

**Locked out?** Reset from the Pi:
```bash
cd ~/code/services-manager/web
npm run user -- list
npm run user -- reset <username>                 # prints a temporary password
npm run user -- reset <username> 'new-password'  # or set one directly
npm run user -- create alex TECHNICIAN "Alex Kim" alex@example.com
npm run user -- set-role alex DISPATCHER
npm run user -- deactivate alex
npm run user -- signout alex
```

## Business features

- **Company settings.** Name, address, contact details, sales tax %, payment terms, invoice footer and time zone. Tax applies to new work orders and invoices.
- **Price book.** Office staff add, edit and retire parts, labor and flat-rate items. Prices for price-book lines are always computed on the server.
- **Maintenance programs.** Configurable tiers (price, visits per year, parts discount). Visits are generated automatically, and the member discount on parts is applied to work orders and invoices.
- **Customers.** Each customer has multiple service locations with access and hazard notes, and an equipment record per unit (type, make/model, serial, tonnage, SEER/AFUE, refrigerant, warranty, condition, replacement flag). Units are retired rather than deleted.
- **Job workflow.** A server-enforced state machine: Unscheduled → Scheduled → En route → In progress → Completed → Invoiced. Steps can't be skipped, and only the office can cancel.
- **Double-booking prevention.** A database exclusion constraint, plus automatic retry when two dispatchers book at once. The losing request gets a clear 409.
- **Work orders.** Itemized and signed in person on the technician's phone. A signed work order is immutable, and a job with a work order can't be invoiced until it is approved.
- **Invoices.** Created from the signed work order (or manual lines when there's no work order). The printable invoice (Print → Save as PDF) shows company details, terms, payments and the footer.
- **Payments.** Recorded manually: cash, check (the check number is required), card on an external terminal (receipt number), ACH or other. Partial payments are supported, and overpayment is blocked. **Voiding** keeps the record, requires a reason, recalculates the balance and is audited. No card data is stored in the app.
- **Reports.** Revenue (voided payments excluded), open AR, AR aging (30/60/90+), jobs by type and the maintenance pipeline.
- **Audit log (owner).**
  - Sign-ins, including failed and throttled attempts
  - Password changes and resets
  - User, settings, price book and tier changes
  - Invoices, payments and voids
  - Job status changes and scheduling
  - Work-order signatures, and customer and equipment changes
- **Backups (owner).** Schedule, back up now, download and delete from the web console; restore on the server.
- **Help center.** In-app guides filtered by role and searchable, with a **?** link on every page. The mobile app has its own offline help screen.

## Security

- **Network:** reachable only over Tailscale (WireGuard plus HTTPS). No router ports are opened, the app binds to 127.0.0.1, and Postgres listens on localhost.
- **Passwords:** scrypt hashes; minimum 10 characters for new passwords; temporary passwords must be changed at first sign-in.
- **Sign-in throttling:** after 5 failures in 15 minutes, a username + IP pair is blocked for 15 minutes. The counter is stored in Postgres, so it survives restarts. The client IP comes from the TCP connection; `X-Forwarded-For` is only trusted from `SM_TRUSTED_PROXIES` (default: localhost, i.e. `tailscale serve`), so clients can't spoof it.
- **Stored credentials:** the SMTP password and offsite storage secret/passphrase are encrypted (AES-256-GCM) with `SM_SECRET_KEY` from `.env.local`, which is not in the database or its backups.
- **Service sandbox:** systemd runs the app with a read-only system and home directory, writable only `/var/lib/services-manager`, its release folder and `/media`/`/mnt`. It also gets no capabilities, private `/tmp` and devices, and a 2 GB memory cap. Photo processing is limited to two images at a time.
- **Sessions:** random 256-bit tokens, stored only as SHA-256 hashes. Cookies are httpOnly and SameSite=Lax, and Secure over HTTPS.
- **Cross-site requests:** browser writes must come from the app's own origin (Origin / Fetch-Metadata check).
- **Security headers:** a Content Security Policy, HSTS, `X-Frame-Options: DENY`, nosniff, a strict referrer policy and a restrictive permissions policy.
- **Errors:** internal error details are logged, never returned to the client. Request bodies are capped at 3 MB.
- **Authorization:** role checks on every API route, and every query is scoped to the company.

### Known limitations
- No online card processing. Payments taken elsewhere are recorded manually.
- Signature capture records the terms, signature image, typed name and timestamp, but has **not** been reviewed for ESIGN/UETA compliance.
- No SMS. Invoices are emailed (PDF attached) through your own SMTP server, or printed.
- The mobile app is online-only (no offline queue).
- Tax is a single company-wide rate applied to taxable items (no per-jurisdiction lookup).
- Lists (jobs, invoices, customers) load in full; fine for a single company's volume for years, but not paginated.

## Project structure

```
services-manager/
├── db/
│   ├── schema.sql                 # Base schema (applied automatically on an empty database)
│   └── migrations/                # Ordered, idempotent migrations (001–012)
├── deploy/
│   ├── setup-pi.sh                # Install / --update / --demo
│   ├── tailscale.sh               # HTTPS remote access
│   ├── backup.sh, restore.sh      # Back up now / restore (schedule is on the Backups page)
│   └── *.service, *.timer         # systemd units
├── web/                           # Next.js app (UI + API)
│   ├── app/                       # Pages (dispatch, schedule, customers, agreements, work orders,
│   │   │                          #   invoices, price book, dashboard, users, settings, backups, audit, help, setup)
│   │   └── api/                   # Route handlers
│   ├── lib/                       # auth, db (with retry), pricing, tenant settings, audit, errors, help content
│   ├── proxy.ts                   # Setup gate, cross-site check, sign-in redirect
│   └── scripts/                   # migrate, seed (demo only), user-admin and backup CLIs
├── mobile/                        # Flutter technician app
├── docs/DISASTER_RECOVERY.md      # Rebuilding on a new Pi from an offsite copy
└── docs/history/                  # Notes from the original Snowflake-hosted prototype
```

## Development

```bash
cd web
npm run dev      # http://localhost:3000, uses web/.env.local
npm test         # unit tests
npm run build    # production build (type-checked)

# Integration tests against a real database. They create and delete their own
# throwaway company, so a dev database is safe:
TEST_DATABASE_URL="$DATABASE_URL" npm test
```

CI (`.github/workflows/ci.yml`) runs on every push and pull request:
- **Web:** typecheck; unit and integration tests against PostgreSQL 17; migrations on a fresh database, run twice to prove they're idempotent; production build; `npm audit`; shell script syntax.
- **Mobile:** `flutter analyze`.

Mobile: see `mobile/README.md`.

## Built with

[Snowflake CoCo](https://docs.snowflake.com/en/user-guide/cortex-code/cortex-code) (Cortex Code)
