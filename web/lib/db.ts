/**
 * Postgres connection helper for the Services Manager OLTP data.
 *
 * Business data (jobs, appointments, invoices, payments, users, sessions) lives in a
 * local PostgreSQL instance on the Raspberry Pi. Postgres gives us ACID transactions,
 * row locks, and the GIST exclusion constraint that prevents double-booking a technician.
 *
 * Connection settings come from the environment (web/.env.local in dev, the systemd
 * EnvironmentFile in production): DATABASE_URL, or PG_HOST / PG_PORT / PG_DATABASE /
 * PG_USER / PG_PASSWORD. Set PG_SSL=true only when connecting to a remote server.
 */

import { Pool, type QueryResultRow } from "pg"

let pool: Pool | null = null

async function getPool(): Promise<Pool> {
  if (pool) return pool

  const ssl = process.env.PG_SSL === "true" ? { rejectUnauthorized: false } : false
  pool = process.env.DATABASE_URL
    ? new Pool({ connectionString: process.env.DATABASE_URL, ssl, max: 10, idleTimeoutMillis: 30_000 })
    : new Pool({
        host: process.env.PG_HOST ?? "localhost",
        port: Number(process.env.PG_PORT ?? "5432"),
        database: process.env.PG_DATABASE ?? "services_manager",
        user: process.env.PG_USER ?? "services_manager",
        password: process.env.PG_PASSWORD,
        ssl,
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

export type TxQuery = <R extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]) => Promise<R[]>

/** Postgres errors that mean "this transaction lost a race; try it again". */
const RETRYABLE = new Set(["40P01", "40001"]) // deadlock_detected, serialization_failure
const MAX_ATTEMPTS = 3

/**
 * Run multiple statements as a single transaction. `fn` receives a client to query on.
 * Deadlocks and serialization failures (e.g. two dispatchers booking the same slot at
 * once) are retried up to 3 times with a short jittered backoff, so `fn` must be safe
 * to re-run. Exclusion-constraint overlaps (23P01) are NOT retried — callers map those
 * to a 409.
 */
export async function withTransaction<T>(fn: (query: TxQuery) => Promise<T>): Promise<T> {
  const p = await getPool()
  for (let attempt = 1; ; attempt++) {
    const client = await p.connect()
    try {
      await client.query("BEGIN")
      const query: TxQuery = async <R extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) => {
        const result = await client.query<R>(sql, params)
        return result.rows
      }
      const result = await fn(query)
      await client.query("COMMIT")
      return result
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {})
      const code = (err as { code?: string })?.code
      if (code && RETRYABLE.has(code) && attempt < MAX_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 20 * attempt + Math.random() * 30))
        continue
      }
      throw err
    } finally {
      client.release()
    }
  }
}

/** Drain the pool (graceful shutdown). */
export async function closePool(): Promise<void> {
  if (pool) {
    const p = pool
    pool = null
    await p.end()
  }
}
