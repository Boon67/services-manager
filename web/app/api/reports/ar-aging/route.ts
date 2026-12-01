/** GET /api/reports/ar-aging — open AR broken into 30/60/90+ day buckets */
import { queryPg } from "@/lib/db"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])

    const rows = await queryPg<{
      current: string; days30: string; days60: string; days90plus: string; total: string
    }>(
      `SELECT
         COALESCE(SUM(balance) FILTER (WHERE age_days <= 30), 0) AS current,
         COALESCE(SUM(balance) FILTER (WHERE age_days > 30 AND age_days <= 60), 0) AS days30,
         COALESCE(SUM(balance) FILTER (WHERE age_days > 60 AND age_days <= 90), 0) AS days60,
         COALESCE(SUM(balance) FILTER (WHERE age_days > 90), 0) AS days90plus,
         COALESCE(SUM(balance), 0) AS total
       FROM (
         SELECT i.total - COALESCE(p.paid, 0) AS balance,
                (CURRENT_DATE - i.created_at::date) AS age_days
         FROM invoices i
         LEFT JOIN (SELECT invoice_id, SUM(amount) AS paid FROM payments WHERE tenant_id = $1 AND voided_at IS NULL GROUP BY invoice_id) p
           ON p.invoice_id = i.invoice_id
         WHERE i.tenant_id = $1 AND i.status IN ('SENT', 'PARTIALLY_PAID')
       ) sub`,
      [user.tenantId],
    )

    return Response.json({
      current: Number(rows[0]?.current ?? 0),
      days30: Number(rows[0]?.days30 ?? 0),
      days60: Number(rows[0]?.days60 ?? 0),
      days90plus: Number(rows[0]?.days90plus ?? 0),
      total: Number(rows[0]?.total ?? 0),
    })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "/api/reports/ar-aging", "Failed")
  }
}
