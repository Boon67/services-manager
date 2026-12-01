/**
 * GET /api/dashboard — owner summary: revenue this week, jobs completed, open
 * invoices, and schedule fill rate for the next 14 days. Matches the Starter-tier
 * "owner dashboard basics" scope from the PRD (FR-RPT-001, trimmed).
 */

import { queryPg } from "@/lib/db"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])

    const [revenueRows, jobsRows, arRows, scheduleRows] = await Promise.all([
      queryPg<{ revenue: string | null }>(
        `SELECT COALESCE(SUM(p.amount), 0) AS revenue
         FROM payments p
         WHERE p.tenant_id = $1 AND p.voided_at IS NULL AND p.captured_at >= now() - interval '7 days'`,
        [user.tenantId],
      ),
      queryPg<{ completed: string }>(
        `SELECT count(*) AS completed FROM jobs
         WHERE tenant_id = $1 AND status IN ('COMPLETED', 'INVOICED') AND updated_at >= now() - interval '7 days'`,
        [user.tenantId],
      ),
      // Open AR is what's still owed: invoice totals minus payments already captured.
      queryPg<{ open_ar: string | null }>(
        `SELECT COALESCE(SUM(i.total - COALESCE(p.paid, 0)), 0) AS open_ar
         FROM invoices i
         LEFT JOIN (SELECT invoice_id, SUM(amount) AS paid FROM payments WHERE tenant_id = $1 AND voided_at IS NULL GROUP BY invoice_id) p
           ON p.invoice_id = i.invoice_id
         WHERE i.tenant_id = $1 AND i.status IN ('SENT', 'PARTIALLY_PAID')`,
        [user.tenantId],
      ),
      queryPg<{ scheduled: string }>(
        `SELECT count(*) AS scheduled FROM appointments
         WHERE tenant_id = $1 AND status <> 'CANCELLED'
           AND time_range && tstzrange(now(), now() + interval '14 days')`,
        [user.tenantId],
      ),
    ])

    return Response.json({
      revenueThisWeek: Number(revenueRows[0]?.revenue ?? 0),
      jobsCompletedThisWeek: Number(jobsRows[0]?.completed ?? 0),
      openAR: Number(arRows[0]?.open_ar ?? 0),
      appointmentsNext14Days: Number(scheduleRows[0]?.scheduled ?? 0),
    })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "GET /api/dashboard", "Failed to load dashboard")
  }
}
