/**
 * Human-readable document numbers (INV-0042, WO-0042, MA-0042).
 *
 * The next number is the highest existing suffix + 1 (not a row count, so a
 * deleted row can't cause a reuse). Reading MAX and inserting is a race, so a
 * transaction-scoped advisory lock per tenant + series serialises callers: two
 * office staff invoicing different jobs at the same moment get 0042 and 0043
 * instead of one of them failing on the unique constraint. The lock is released
 * automatically when the caller's transaction ends.
 *
 * Must be called with a `withTransaction` query; with a bare pool query the
 * lock would be released immediately and protect nothing.
 */

import type { TxQuery } from "@/lib/db"

const SERIES = {
  invoice: { table: "invoices", column: "invoice_number", prefix: "INV" },
  workOrder: { table: "work_orders", column: "work_order_number", prefix: "WO" },
  agreement: { table: "service_agreements", column: "agreement_number", prefix: "MA" },
} as const

export type NumberSeries = keyof typeof SERIES

export async function nextNumber(query: TxQuery, tenantId: string, series: NumberSeries): Promise<string> {
  const { table, column, prefix } = SERIES[series]
  await query("SELECT pg_advisory_xact_lock(hashtext($1))", [`number:${series}:${tenantId}`])
  const rows = await query<{ max_suffix: number | null }>(
    `SELECT MAX(substring(${column} FROM '^${prefix}-(\\d+)$')::int) AS max_suffix FROM ${table} WHERE tenant_id = $1`,
    [tenantId],
  )
  return `${prefix}-${String((rows[0]?.max_suffix ?? 0) + 1).padStart(4, "0")}`
}
