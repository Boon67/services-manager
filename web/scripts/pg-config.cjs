// Shared Postgres connection config for CLI scripts (migrate, seed, user admin).
// Reads DATABASE_URL (or PG_HOST/PG_PORT/PG_DATABASE/PG_USER/PG_PASSWORD) from the
// environment, loading web/.env.local first if present — the same file the
// systemd service uses.
const fs = require("fs")
const path = require("path")

function loadEnv() {
  for (const name of [".env.local", ".env"]) {
    const file = path.join(__dirname, "..", name)
    if (!fs.existsSync(file)) continue
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/)
      if (!m || process.env[m[1]] !== undefined) continue
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2")
    }
  }
}

function pgConfig() {
  loadEnv()
  const ssl = process.env.PG_SSL === "true" ? { rejectUnauthorized: false } : false
  if (process.env.DATABASE_URL) return { connectionString: process.env.DATABASE_URL, ssl }
  return {
    host: process.env.PG_HOST ?? "localhost",
    port: Number(process.env.PG_PORT ?? "5432"),
    database: process.env.PG_DATABASE ?? "services_manager",
    user: process.env.PG_USER ?? "services_manager",
    password: process.env.PG_PASSWORD,
    ssl,
  }
}

module.exports = { pgConfig, loadEnv }
