// One-off: apply db/schema.sql + db/seed_apex_hvac.sql to the Snowflake Postgres
// instance saved as [services_manager_pg] in ~/.pg_service.conf, connecting as the
// `application` role (password read from ~/.pgpass). Then map the demo personas to
// real Snowflake usernames. Never prints credentials.
const fs = require("fs")
const os = require("os")
const path = require("path")
const dns = require("dns").promises
const { Client } = require("pg")

/** A just-created host can be negatively cached by the local resolver; fall back to public DNS. */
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

const svc = fs.readFileSync(path.join(os.homedir(), ".pg_service.conf"), "utf8")
const section = svc.split(/^\[/m).find((s) => s.startsWith("services_manager_pg]"))
const host = section.match(/^host=(.+)$/m)[1].trim()
const caPath = section.match(/^sslrootcert=(.+)$/m)?.[1].trim()

const entry = fs
  .readFileSync(path.join(os.homedir(), ".pgpass"), "utf8")
  .split("\n")
  .map((l) => l.split(":"))
  .find((p) => p[0] === host && p[3] === "application")
if (!entry) throw new Error("No application entry in ~/.pgpass")
const password = entry.slice(4).join(":")

const root = path.join(__dirname, "..", "..", "db")
const PERSONAS = [
  ["DEMO_OWNER", "DEPLOY_USER"],
  ["DEMO_TECH_1", "SERVICES_MANAGER_TECH_DEMO"],
]

;(async () => {
  const c = new Client({
    host: await resolveHost(host),
    port: 5432,
    database: "postgres",
    user: "application",
    password,
    // servername keeps certificate verification pinned to the real hostname
    // even when connecting by IP.
    ssl: caPath
      ? { ca: fs.readFileSync(caPath, "utf8"), rejectUnauthorized: true, servername: host }
      : { rejectUnauthorized: false, servername: host },
  })
  await c.connect()
  try {
    const existing = await c.query("SELECT to_regclass('public.tenants') AS t")
    await c.query("BEGIN")
    await c.query(fs.readFileSync(path.join(root, "schema.sql"), "utf8"))
    if (!existing.rows[0].t) {
      await c.query(fs.readFileSync(path.join(root, "seed_apex_hvac.sql"), "utf8"))
      console.log("schema + seed applied")
    } else {
      console.log("schema applied; tables already existed, seed skipped")
    }
    for (const [from, to] of PERSONAS) {
      await c.query("UPDATE users SET snowflake_username = $2 WHERE snowflake_username = $1", [from, to])
    }
    await c.query("COMMIT")
    const counts = await c.query(`SELECT
      (SELECT count(*) FROM customers) AS customers, (SELECT count(*) FROM jobs) AS jobs,
      (SELECT count(*) FROM technicians) AS technicians, (SELECT count(*) FROM price_book_items) AS price_book`)
    console.log("counts:", counts.rows[0])
    const users = await c.query("SELECT snowflake_username, full_name, role FROM users ORDER BY role, full_name")
    console.table(users.rows)
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {})
    throw e
  } finally {
    await c.end()
  }
})().catch((e) => {
  console.error("provisioning failed:", e.message)
  process.exit(1)
})
