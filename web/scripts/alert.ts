/**
 * Health alerts from the command line (uses web/.env.local).
 *
 *   npm run alert -- --check                 # what the backup timer runs: email/heartbeat as needed
 *   npm run alert -- --status                # print current problems
 *   npm run alert -- --unit-failed <unit>    # systemd OnFailure hook (services-manager-notify@.service)
 */

import { createRequire } from "module"

createRequire(__filename)("./pg-config.cjs").loadEnv()

async function main() {
  const alerts = await import("../lib/alerts")
  const { closePool } = await import("../lib/db")
  const args = process.argv.slice(2)
  try {
    if (args[0] === "--unit-failed") {
      const unit = args[1] ?? "unknown"
      if (!/^[A-Za-z0-9@._:-]+$/.test(unit)) throw new Error("Invalid unit name")
      console.log((await alerts.notifyFailure(unit)) ? `alert sent for ${unit}` : `no alert sent for ${unit} (rate-limited, disabled, or email not set up)`)
    } else if (args[0] === "--status") {
      const { currentProblems } = await import("../lib/health")
      const problems = await currentProblems()
      if (!problems.length) console.log("All good.")
      for (const p of problems) console.log(`${p.level.toUpperCase()}: ${p.title} — ${p.detail}`)
    } else {
      const r = await alerts.runAlertCheck()
      for (const k of r.emailed) console.log(`alert emailed: ${k}`)
      for (const k of r.resolved) console.log(`resolved: ${k}`)
      if (r.note) console.log(r.note)
      if (r.heartbeat === "failed") console.log("heartbeat ping failed")
    }
  } finally {
    await closePool()
  }
}

main().catch((e) => {
  console.error((e as Error).message)
  process.exit(1)
})
