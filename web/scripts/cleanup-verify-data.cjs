// Remove the records created by scripts/verify-owner.cjs (customer named
// "Verify Script Customer" and everything hanging off it). Never prints credentials.
const fs = require("fs")
const os = require("os")
const path = require("path")
const dns = require("dns").promises
const { Client } = require("pg")

const svc = fs.readFileSync(path.join(os.homedir(), ".pg_service.conf"), "utf8")
const section = svc.split(/^\[/m).find((s) => s.startsWith("services_manager_pg]"))
const host = section.match(/^host=(.+)$/m)[1].trim()
const caPath = section.match(/^sslrootcert=(.+)$/m)?.[1].trim()
const entry = fs
  .readFileSync(path.join(os.homedir(), ".pgpass"), "utf8")
  .split("\n")
  .map((l) => l.split(":"))
  .find((p) => p[0] === host && p[3] === "application")

async function resolveHost(name) {
  try {
    await dns.lookup(name)
    return name
  } catch {
    const r = new dns.Resolver()
    r.setServers(["8.8.8.8", "1.1.1.1"])
    return (await r.resolve4(name))[0]
  }
}

;(async () => {
  const c = new Client({
    host: await resolveHost(host),
    port: 5432,
    database: "postgres",
    user: "application",
    password: entry.slice(4).join(":"),
    ssl: { ca: fs.readFileSync(caPath, "utf8"), rejectUnauthorized: true, servername: host },
  })
  await c.connect()
  try {
    await c.query("BEGIN")
    const ids = (await c.query("SELECT customer_id FROM customers WHERE name = 'Verify Script Customer'")).rows.map((r) => r.customer_id)
    if (ids.length) {
      const jobs = `SELECT job_id FROM jobs WHERE customer_id = ANY($1::uuid[])`
      await c.query(`DELETE FROM payments WHERE invoice_id IN (SELECT invoice_id FROM invoices WHERE job_id IN (${jobs}))`, [ids])
      await c.query(`DELETE FROM invoice_line_items WHERE invoice_id IN (SELECT invoice_id FROM invoices WHERE job_id IN (${jobs}))`, [ids])
      await c.query(`DELETE FROM invoices WHERE job_id IN (${jobs})`, [ids])
      await c.query(`DELETE FROM work_orders WHERE job_id IN (${jobs})`, [ids])
      await c.query(`DELETE FROM appointments WHERE job_id IN (${jobs})`, [ids])
      await c.query(`DELETE FROM jobs WHERE customer_id = ANY($1::uuid[])`, [ids])
      await c.query(`DELETE FROM service_locations WHERE customer_id = ANY($1::uuid[])`, [ids])
      await c.query(`DELETE FROM customers WHERE customer_id = ANY($1::uuid[])`, [ids])
    }
    await c.query("COMMIT")
    console.log(`removed ${ids.length} test customer(s) and their records`)
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {})
    throw e
  } finally {
    await c.end()
  }
})().catch((e) => {
  console.error("cleanup failed:", e.message)
  process.exit(1)
})
