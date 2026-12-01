// Run all migrations in db/migrations/ against the live Postgres instance.
// Reads connection from ~/.pg_service.conf + ~/.pgpass (the [services_manager_pg] entry).
// Falls back to public DNS if the local resolver hasn't propagated the host yet.
// Usage: node scripts/migrate.cjs
const fs = require("fs")
const os = require("os")
const path = require("path")
const dns = require("dns").promises
const { Client } = require("pg")

const migrationsDir = path.join(__dirname, "..", "..", "db", "migrations")

const svc = fs.readFileSync(path.join(os.homedir(), ".pg_service.conf"), "utf8")
const section = svc.split(/^\[/m).find((s) => s.startsWith("services_manager_pg]"))
if (!section) throw new Error("No [services_manager_pg] in ~/.pg_service.conf")
const host = section.match(/^host=(.+)$/m)[1].trim()
const caPath = section.match(/^sslrootcert=(.+)$/m)?.[1].trim()
const entry = fs
  .readFileSync(path.join(os.homedir(), ".pgpass"), "utf8")
  .split("\n")
  .map((l) => l.split(":"))
  .find((p) => p[0] === host && p[3] === "application")
if (!entry) throw new Error("No application entry in ~/.pgpass for " + host)

async function resolveHost(name) {
  try { await dns.lookup(name); return name } catch {
    try {
      const r = new dns.Resolver(); r.setServers(["8.8.8.8", "1.1.1.1"])
      return (await r.resolve4(name))[0]
    } catch {
      // Last resort: try the DESCRIBE output from Snowflake if public DNS also fails
      throw new Error(`Cannot resolve ${name} via local or public DNS. Wait a few minutes or check the instance.`)
    }
  }
}

;(async () => {
  const c = new Client({
    host: await resolveHost(host), port: 5432, database: "postgres", user: "application",
    password: entry.slice(4).join(":"),
    ssl: caPath ? { ca: fs.readFileSync(caPath, "utf8"), rejectUnauthorized: true, servername: host } : { rejectUnauthorized: false, servername: host },
  })
  await c.connect()
  try {
    // Create a migrations tracking table if not exists
    await c.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT now()
    )`)
    const applied = new Set((await c.query("SELECT filename FROM schema_migrations")).rows.map((r) => r.filename))

    const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()
    for (const file of files) {
      if (applied.has(file)) { console.log(`skip ${file} (already applied)`); continue }
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8")
      console.log(`applying ${file}...`)
      await c.query("BEGIN")
      await c.query(sql)
      await c.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [file])
      await c.query("COMMIT")
      console.log(`  done`)
    }

    // Post-migration check
    const tables = await c.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")
    console.log(`\n${tables.rows.length} tables:`, tables.rows.map((r) => r.tablename).join(", "))
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {})
    throw e
  } finally { await c.end() }
})().catch((e) => { console.error("migration failed:", e.message); process.exit(1) })
