/** GET /api/reports/pipeline — maintenance visits due and agreement renewals */
import { queryPg } from "@/lib/db"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])

    const visits = await queryPg<{ due_this_month: string; due_next_month: string }>(
      `SELECT
         COUNT(*) FILTER (WHERE scheduled_month >= date_trunc('month', CURRENT_DATE)
                            AND scheduled_month < date_trunc('month', CURRENT_DATE) + interval '1 month') AS due_this_month,
         COUNT(*) FILTER (WHERE scheduled_month >= date_trunc('month', CURRENT_DATE) + interval '1 month'
                            AND scheduled_month < date_trunc('month', CURRENT_DATE) + interval '2 months') AS due_next_month
       FROM agreement_visits
       WHERE tenant_id = $1 AND status = 'UPCOMING'`,
      [user.tenantId],
    )

    const renewals = await queryPg<{ renewals_in_60_days: string }>(
      `SELECT COUNT(*) AS renewals_in_60_days
       FROM service_agreements
       WHERE tenant_id = $1 AND status = 'ACTIVE'
         AND end_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 60`,
      [user.tenantId],
    )

    const activeAgreements = await queryPg<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM service_agreements WHERE tenant_id = $1 AND status = 'ACTIVE'",
      [user.tenantId],
    )

    return Response.json({
      dueThisMonth: Number(visits[0]?.due_this_month ?? 0),
      dueNextMonth: Number(visits[0]?.due_next_month ?? 0),
      renewalsIn60Days: Number(renewals[0]?.renewals_in_60_days ?? 0),
      activeAgreements: Number(activeAgreements[0]?.count ?? 0),
    })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "/api/reports/pipeline", "Failed")
  }
}
