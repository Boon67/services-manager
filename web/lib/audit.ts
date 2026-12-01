/**
 * Append-only audit trail (`audit_log`). Call inside the same transaction as the
 * change when one is open (pass its `query`), so the record and the change commit
 * together. Audit failures outside a transaction are logged, never thrown — an
 * audit hiccup must not block a sign-in.
 */

import { headers } from "next/headers"
import { queryPg, type TxQuery } from "@/lib/db"
import { logError } from "@/lib/log"
import type { AppUser } from "@/lib/auth"

export interface AuditEntry {
  action: string
  entityType?: string
  entityId?: string | null
  details?: Record<string, unknown>
}

export async function clientIp(): Promise<string | null> {
  try {
    const h = await headers()
    return h.get("x-forwarded-for")?.split(",")[0].trim() ?? h.get("x-real-ip") ?? null
  } catch {
    return null
  }
}

export async function logAudit(
  actor: Pick<AppUser, "userId" | "tenantId" | "fullName"> | null,
  entry: AuditEntry,
  query?: TxQuery,
): Promise<void> {
  const sql = `INSERT INTO audit_log (tenant_id, user_id, actor_name, action, entity_type, entity_id, details, ip)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`
  const params = [
    actor?.tenantId ?? null,
    actor?.userId ?? null,
    actor?.fullName ?? null,
    entry.action,
    entry.entityType ?? null,
    entry.entityId ?? null,
    JSON.stringify(entry.details ?? {}),
    await clientIp(),
  ]
  if (query) {
    await query(sql, params)
    return
  }
  try {
    await queryPg(sql, params)
  } catch (e) {
    logError("audit write failed", e, { action: entry.action })
  }
}
