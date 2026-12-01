# Disaster recovery runbook

Use this when the Pi is lost, stolen, or its disk has died, and you need the business running again on new hardware. If the Pi still works and you only need to undo a mistake, restore a local backup instead: **Help → Backups → Restore**.

Rehearse this once on a spare SD card or Pi, so the first time isn't the real thing.

## What you need

| Item | Where it comes from |
|------|---------------------|
| A Raspberry Pi 5 (or any arm64/x86 Debian machine) | — |
| The offsite **storage login**: bucket name, endpoint, region, access key ID and secret. Or the USB drive. | Your Backblaze / AWS / Wasabi / R2 account |
| The offsite **passphrase** | Wherever the owner wrote it down. It cannot be recovered. |
| This repository | `git clone https://github.com/Boon67/services-manager.git` |

## Steps

### 1. Install the software (empty database)
```bash
git clone https://github.com/Boon67/services-manager.git ~/code/services-manager
cd ~/code/services-manager
./deploy/setup-pi.sh
```
**Do not run the setup wizard** in the browser. The restore replaces the database anyway.

### 2. Download and decrypt the newest offsite copy
Cloud storage (secrets go in environment variables, never on the command line):
```bash
cd ~/code/services-manager/web
read -rp "Access key ID: " OFFSITE_ACCESS_KEY_ID; export OFFSITE_ACCESS_KEY_ID
read -rsp "Secret access key: " OFFSITE_SECRET_ACCESS_KEY; echo; export OFFSITE_SECRET_ACCESS_KEY
npm run offsite -- list  --bucket <bucket> --endpoint <endpoint> [--region <region>] [--prefix services-manager]
npm run offsite -- fetch latest --bucket <bucket> --endpoint <endpoint> [--region <region>] [--prefix services-manager]
```
- For Amazon S3, leave out `--endpoint` and give `--region`.
- `--prefix` is the "Folder in the bucket" from the Backups page (default `services-manager`).

USB drive: mount it first (e.g. at `/media/usb`), then:
```bash
npm run offsite -- fetch latest --folder /media/usb/backups
```

You'll be asked for the passphrase. The command writes `<name>.dump` and `<name>.photos/` into `/var/lib/services-manager/backups`. Use `--to <dir>` to choose another folder. Each file is authenticated as it's decrypted, so a wrong passphrase or damaged file stops with an error rather than producing a bad restore. To restore an older copy, replace `latest` with a file name from `list`.

### 3. Restore
The fetch prints the exact command; it looks like:
```bash
sudo ./deploy/restore.sh /var/lib/services-manager/backups/services_manager_<time>_<kind>.dump
```
Type `RESTORE` to confirm. The backup loads into a staging database, then is swapped in; photos are restored from the `.photos` folder; migrations bring an older backup up to the current version; the app restarts.

### 4. Reconnect
1. Sign in with your normal username and password (they're in the backup).
2. **Settings → Email:** re-enter the SMTP password, then **Send test**. Stored passwords were encrypted with the old Pi's `SM_SECRET_KEY`, which wasn't in the backup.
3. **Backups → Offsite copy:** re-enter the secret access key and the passphrase, **Test connection**, **Save**. The new Pi then continues sending to the same destination.
4. **Remote access:** run `./deploy/tailscale.sh`. Remove the old Pi from the Tailscale admin console first if it's still listed, so the new one can take the `services` name. Phones keep the same address.
5. Check **Settings → Alerts** and the heartbeat URL.

### 5. Check
- The dashboard shows recent jobs and invoices.
- Customers' photos open.
- **Backups → Back up now** succeeds; then **Upload now** succeeds.
- No red banner at the top of the page.

Data entered after the copy you restored was made is lost. Re-enter it from paper or the technicians' phones.

## Tips to keep recovery easy
- Keep the passphrase, storage login and this runbook together, somewhere away from the Pi (a password manager the owner and one other person can access).
- If you want a copy of `SM_SECRET_KEY` from `web/.env.local` there too, saved credentials keep working after a restore.
- A heartbeat URL (Settings → Alerts) tells you quickly if the Pi goes offline.
