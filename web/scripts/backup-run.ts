/**
 * Database backups from the command line. Uses web/.env.local and the same
 * engine as the web console (lib/backup.ts), so every backup shows up there.
 *
 *   npm run backup -- --scheduled          # what the systemd timer runs every 15 min:
 *                                          #   back up only if the schedule says one is due,
 *                                          #   then send it offsite if that's set up and due,
 *                                          #   then run the health/alert check
 *   npm run backup                         # back up now (kind MANUAL)
 *   npm run backup -- --kind=PRE_UPDATE    # tagged backup (PRE_UPDATE / PRE_RESTORE)
 *   npm run backup -- --list               # show the catalog
 */

import { createRequire } from "module"

createRequire(__filename)("./pg-config.cjs").loadEnv()

async function main() {
  // Imported after loadEnv() so the database pool sees DATABASE_URL.
  const backup = await import("../lib/backup")
  const { closePool } = await import("../lib/db")
  const args = process.argv.slice(2)
  try {
    await backup.syncCatalog()
    if (args.includes("--list")) {
      const rows = await backup.listBackups()
      console.table(rows.map((r) => ({
        when: new Date(r.created_at).toLocaleString(), kind: r.kind, status: r.status,
        size: r.size_bytes ? `${(Number(r.size_bytes) / 1024 / 1024).toFixed(1)} MB` : "", file: r.filename,
      })))
      console.log(`Folder: ${backup.backupDir()}`)
      return
    }
    if (args.includes("--scheduled")) {
      // A failed local backup must not stop the offsite copy of an earlier one
      // (and vice versa); report both, fail the unit if either failed.
      let failed = false
      try {
        const result = await backup.runScheduledIfDue()
        if (result === "ran") console.log("scheduled backup ok")
      } catch (e) {
        failed = true
        console.error(`scheduled backup failed: ${(e as Error).message}`)
      }
      const { runOffsiteIfDue, getOffsiteSettings } = await import("../lib/offsite")
      const offsite = await runOffsiteIfDue()
      if (offsite === "ran") console.log("offsite copy ok")
      if (offsite === "failed") {
        failed = true
        console.error(`offsite copy failed: ${(await getOffsiteSettings()).lastError}`)
      }
      // Health check last, so it sees the results above.
      try {
        const r = await (await import("../lib/alerts")).runAlertCheck()
        for (const k of r.emailed) console.log(`alert emailed: ${k}`)
      } catch (e) {
        console.error(`alert check failed: ${(e as Error).message}`)
      }
      if (failed) process.exitCode = 1
      return
    }
    const kindArg = args.find((a) => a.startsWith("--kind="))?.split("=")[1] ?? "MANUAL"
    if (!["MANUAL", "PRE_UPDATE", "PRE_RESTORE"].includes(kindArg)) throw new Error(`Unknown --kind=${kindArg}`)
    const row = await backup.runBackup(kindArg as "MANUAL" | "PRE_UPDATE" | "PRE_RESTORE")
    console.log(`backup ok: ${backup.backupPath(row.filename)} (${(Number(row.size_bytes) / 1024 / 1024).toFixed(1)} MB)`)
  } finally {
    await closePool()
  }
}

main().catch((e) => {
  console.error((e as Error).message)
  process.exit(1)
})
