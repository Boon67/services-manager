/**
 * GET /api/audit — owner only. Newest first.
 * Query: action (prefix, e.g. "payment" or "auth.login_failed"), userId, entityId,
 *        from / to (YYYY-MM-DD), before (audit_id cursor for paging), limit (≤ 200).
 */

import { queryPg } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const q = new URL(req.url).searchParams
    const where = ["(a.tenant_id = $1 OR a.tenant_id IS NULL)"]
    const params: unknown[] = [user.tenantId]
    const add = (cond: string, v: unknown) => { params.push(v); where.push(cond.replace("?", `$${params.length}`)) }

    if (q.get("action")) add("a.action LIKE ? || '%'", q.get("action"))
    if (q.get("userId")) add("a.user_id = ?::uuid", q.get("userId"))
    if (q.get("entityId")) add("a.entity_id = ?", q.get("entityId"))
    if (q.get("from")) add("a.created_at >= ?::date", q.get("from"))
    if (q.get("to")) add("a.created_at < ?::date + 1", q.get("to"))
    if (q.get("before")) add("a.audit_id < ?::bigint", q.get("before"))
    const limit = Math.min(Math.max(Number(q.get("limit") ?? 100) || 100, 1), 200)

    const rows = await queryPg(
      `SELECT a.audit_id, a.created_at, a.action, a.entity_type, a.entity_id, a.details, a.ip,
              COALESCE(u.full_name, a.actor_name) AS actor
         FROM audit_log a
         LEFT JOIN users u ON u.user_id = a.user_id
        WHERE ${where.join(" AND ")}
        ORDER BY a.audit_id DESC
        LIMIT ${limit}`,
      params,
    )
    return Response.json(rows)
  } catch (e) {
    return handleRouteError(e, "GET /api/audit", "Failed to load audit log")
  }
}
