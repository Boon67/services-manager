/**
 * Offsite backups from the command line.
 *
 * On a working install (settings come from the database):
 *   npm run offsite -- status              # configuration and last run
 *   npm run offsite -- test                # check credentials, access and passphrase
 *   npm run offsite -- run                 # upload the newest backup now
 *   npm run offsite -- list                # backups at the destination
 *   npm run offsite -- fetch latest        # download + decrypt into the backup folder
 *
 * Disaster recovery on a NEW Pi (no database yet) — describe the destination
 * with flags; secrets come from the environment or a prompt, never the command line:
 *   OFFSITE_ACCESS_KEY_ID=... OFFSITE_SECRET_ACCESS_KEY=... \
 *   npm run offsite -- list  --bucket my-bucket --endpoint https://s3.us-west-004.backblazeb2.com [--region ..] [--prefix services-manager]
 *   npm run offsite -- fetch latest --folder /media/usb/backups [--to /var/lib/services-manager/backups]
 * OFFSITE_PASSPHRASE is read from the environment, or asked for.
 * Then: sudo ./deploy/restore.sh <printed .dump path>
 */

import { createRequire } from "module"
import readline from "node:readline"

const require_ = createRequire(__filename)
try {
  require_("./pg-config.cjs").loadEnv()
} catch {
  // No .env.local on a fresh machine: fine for flag-driven recovery.
}

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`)
  if (i >= 0) return args[i + 1]
  return args.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=")
}

/** Arguments that are neither a --flag nor the value after one. */
function positional(args: string[]): string[] {
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      if (!args[i].includes("=")) i++ // skip its value
    } else out.push(args[i])
  }
  return out
}

async function ask(question: string, hidden = false): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  if (hidden) {
    // Echo nothing while typing.
    ;(rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
      if (s.includes(question)) process.stdout.write(s)
    }
  }
  const answer = await new Promise<string>((resolve) => rl.question(question, resolve))
  rl.close()
  if (hidden) process.stdout.write("\n")
  return answer
}

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`

async function main() {
  const [cmd = "status", ...rest] = process.argv.slice(2)
  const offsite = await import("../lib/offsite")
  const usingFlags = !!(flag(rest, "bucket") || flag(rest, "folder"))
  let closePool: (() => Promise<void>) | null = null

  try {
    // Destination + passphrase: from flags/env (recovery) or the database (normal).
    let dest: import("../lib/offsite").DestinationConfig
    let passphrase: string | null = process.env.OFFSITE_PASSPHRASE ?? null
    if (usingFlags) {
      dest = flag(rest, "folder")
        ? { destination: "FOLDER", folderPath: flag(rest, "folder"), s3Prefix: flag(rest, "prefix") ?? "services-manager" }
        : {
            destination: "S3", s3Bucket: flag(rest, "bucket"), s3Endpoint: flag(rest, "endpoint") ?? null, s3Region: flag(rest, "region") ?? null,
            s3Prefix: flag(rest, "prefix") ?? "services-manager",
            s3AccessKeyId: process.env.OFFSITE_ACCESS_KEY_ID ?? (await ask("Access key ID: ")),
            s3SecretAccessKey: process.env.OFFSITE_SECRET_ACCESS_KEY ?? (await ask("Secret access key: ", true)),
          }
    } else {
      closePool = (await import("../lib/db")).closePool
      const s = await offsite.getOffsiteSettings()
      if (cmd === "status") {
        const pub = offsite.toPublicOffsite(s)
        console.log(JSON.stringify({ ...pub, destinationLabel: offsite.missingConfig(s) ? null : offsite.openStore(s).label }, null, 2))
        return
      }
      if (cmd === "run") {
        const r = await offsite.runOffsite()
        console.log(r.skipped ? `${r.filename} was already offsite; retention checked.` : `uploaded ${r.filename} (${mb(r.bytesUploaded)}, ${r.photosUploaded} new photo files); ${r.pruned} old backup(s) removed`)
        return
      }
      dest = s
      passphrase = passphrase ?? s.passphrase
    }
    if (!passphrase && cmd !== "status") passphrase = await ask("Backup passphrase: ", true)

    const store = offsite.openStore(dest)
    if (cmd === "test") {
      const r = await offsite.testDestination(dest, passphrase!)
      console.log(`OK: ${r.label} — ${r.backups} backup(s) there${r.isNew ? " (new destination, initialised)" : ""}`)
    } else if (cmd === "list") {
      await offsite.unlock(store, passphrase!, false)
      const rows = await offsite.listRemoteBackups(store)
      if (!rows.length) console.log(`No backups at ${store.label}.`)
      else console.table(rows.map((r) => ({ file: r.filename, size: mb(r.sizeBytes), uploaded: r.uploadedAt ? new Date(r.uploadedAt).toLocaleString() : "" })))
    } else if (cmd === "fetch") {
      const which = positional(rest)[0] ?? "latest"
      const all = await offsite.listRemoteBackups(store)
      const name = which === "latest" ? all[0]?.filename : which
      if (!name || !all.some((b) => b.filename === name)) throw new Error(which === "latest" ? `No backups at ${store.label}.` : `${which} isn't at ${store.label}. Run 'list' to see what's there.`)
      const to = flag(rest, "to") ?? process.env.SM_BACKUP_DIR ?? "/var/lib/services-manager/backups"
      const r = await offsite.fetchBackup(store, passphrase!, name, to, (m) => console.log(m))
      console.log(`\nDownloaded and decrypted: ${r.dump} (+ ${r.photos} photos)`)
      console.log(`To restore it:  sudo ./deploy/restore.sh ${r.dump}`)
    } else {
      throw new Error(`Unknown command '${cmd}'. Use status, test, run, list or fetch.`)
    }
  } finally {
    await closePool?.()
  }
}

main().catch((e) => {
  console.error(e?.message ?? String(e))
  process.exit(1)
})
