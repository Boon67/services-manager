/**
 * Postgres connection helper for the Services Manager OLTP data.
 *
 * This app's business data (jobs, appointments, invoices, payments) lives in a real
 * Snowflake Postgres instance, not in native Snowflake warehouse tables. That's a
 * deliberate choice validated in an earlier spike: ACID transactions, row locks, and
 * the GIST exclusion constraint that prevents double-booking a technician are all
 * things Snowflake's own warehouse tables cannot give us. `lib/snowflake.ts`'s
 * `querySnowflake` remains available for anything that *does* want to read from
 * native Snowflake tables (e.g. a future Cortex AI or reporting page); this file is
 * for the Postgres-backed core loop.
 *
 * Credentials come from `getSecret("PG_CREDENTIALS", SecretType.PASSWORD)` — never
 * read directly from env vars — so the same code path works locally (env var
 * fallback) and in SPCS (mounted secret file). Host/port/database are not secret,
 * so they're plain environment variables declared in app.yml.
 */

import { Pool, type QueryResultRow } from "pg"
import { getSecret, SecretType } from "@/lib/snowflake"

let pool: Pool | null = null

async function getPool(): Promise<Pool> {
  if (pool) return pool

  const { username, password } = getSecret("PG_CREDENTIALS", SecretType.PASSWORD)
  const host = process.env.PG_HOST
  const port = Number(process.env.PG_PORT ?? "5432")
  const database = process.env.PG_DATABASE ?? "postgres"

  if (!host) {
    throw new Error("PG_HOST is not set. Declare it under environment_variables in app.yml.")
  }

  pool = new Pool({
    host,
    port,
    database,
    user: username,
    password,
    // Encrypted but not CA-verified against Node's trust store — matches
    // `sslmode=require` in the psycopg2 spike that validated this instance's
    // TLS behavior. Snowflake Postgres's cert chain isn't in Node's default
    // trust store; this is the same posture, not a weaker one.
    ssl: { rejectUnauthorized: false },
    max: 10,
    idleTimeoutMillis: 30_000,
  })
  return pool
}

/**
 * Run a parameterized query against the Postgres instance. Always use `$1`, `$2`, ...
 * placeholders and pass values via `params` — never string-concatenate input into SQL.
 */
export async function queryPg<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const p = await getPool()
  const result = await p.query<T>(sql, params)
  return result.rows
}

/** Run multiple statements as a single transaction. `fn` receives a client to query on. */
export async function withTransaction<T>(fn: (query: <R extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]) => Promise<R[]>) => Promise<T>): Promise<T> {
  const p = await getPool()
  const client = await p.connect()
  try {
    await client.query("BEGIN")
    const query = async <R extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<R[]> => {
      const result = await client.query<R>(sql, params)
      return result.rows
    }
    const result = await fn(query)
    await client.query("COMMIT")
    return result
  } catch (err) {
    await client.query("ROLLBACK")
    throw err
  } finally {
    client.release()
  }
}
