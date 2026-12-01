// Create the schema (first run only) and apply all migrations in db/migrations/.
// Connection comes from DATABASE_URL / PG_* in web/.env.local (see scripts/pg-config.cjs).
// Usage: node scripts/migrate.cjs
const fs = require("fs")
const path = require("path")
const { Client } = require("pg")
const { pgConfig } = require("./pg-config.cjs")

const dbDir = path.join(__dirname, "..", "..", "db")
const migrationsDir = path.join(dbDir, "migrations")

;(async () => {
  const c = new Client(pgConfig())
  await c.connect()
  try {
    // Fresh database: create the canonical schema before applying migrations.
    const hasSchema = (await c.query("SELECT to_regclass('public.tenants') IS NOT NULL AS ok")).rows[0].ok
    if (!hasSchema) {
      console.log("empty database — applying db/schema.sql...")
      await c.query(fs.readFileSync(path.join(dbDir, "schema.sql"), "utf8"))
    }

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
