/** GET /api/reports/revenue — weekly revenue series + jobs by type */
import { queryPg } from "@/lib/db"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const requested = Number(new URL(req.url).searchParams.get("months") ?? "6")
    const months = Number.isInteger(requested) ? Math.min(Math.max(requested, 1), 36) : 6

    const weekly = await queryPg(
      `SELECT date_trunc('week', p.received_on)::date AS week,
              ROUND(SUM(p.amount)::numeric, 2) AS revenue
       FROM payments p
       WHERE p.tenant_id = $1 AND p.voided_at IS NULL AND p.received_on >= CURRENT_DATE - ($2 || ' months')::interval
       GROUP BY 1 ORDER BY 1`,
      [user.tenantId, months],
    )

    const byType = await queryPg(
      `SELECT j.job_type, COUNT(*)::int AS count
       FROM jobs j
       WHERE j.tenant_id = $1 AND j.status IN ('COMPLETED','INVOICED')
         AND j.updated_at >= now() - ($2 || ' months')::interval
       GROUP BY 1 ORDER BY count DESC`,
      [user.tenantId, months],
    )

    return Response.json({ weekly, byType })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "/api/reports/revenue", "Failed")
  }
}
