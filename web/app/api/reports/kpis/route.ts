/** GET /api/reports/kpis?range=this_month&compare=last_month */
import { queryPg } from "@/lib/db"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

function dateRange(range: string): { from: string; to: string } {
  const now = new Date()
  const y = now.getFullYear(), m = now.getMonth()
  if (range === "this_week") {
    const d = now.getDay()
    const mon = new Date(now); mon.setDate(now.getDate() - ((d + 6) % 7))
    const sun = new Date(mon); sun.setDate(mon.getDate() + 6)
    return { from: mon.toISOString().slice(0, 10), to: sun.toISOString().slice(0, 10) }
  }
  if (range === "last_month") {
    const from = new Date(y, m - 1, 1)
    const to = new Date(y, m, 0)
    return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) }
  }
  // default: this_month
  const from = new Date(y, m, 1)
  const to = new Date(y, m + 1, 0)
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) }
}

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const { searchParams } = new URL(req.url)
    const range = dateRange(searchParams.get("range") ?? "this_month")
    const compare = dateRange(searchParams.get("compare") ?? "last_month")

    const kpiSql = `
      SELECT
        COALESCE(SUM(p.amount) FILTER (WHERE p.captured_at::date BETWEEN $2 AND $3), 0) AS revenue,
        COALESCE(SUM(p.amount) FILTER (WHERE p.captured_at::date BETWEEN $4 AND $5), 0) AS prior_revenue,
        COUNT(DISTINCT j.job_id) FILTER (WHERE j.status IN ('COMPLETED','INVOICED') AND j.updated_at::date BETWEEN $2 AND $3) AS job_count,
        COUNT(DISTINCT j.job_id) FILTER (WHERE j.status IN ('COMPLETED','INVOICED') AND j.updated_at::date BETWEEN $4 AND $5) AS prior_job_count
      FROM jobs j
      FULL OUTER JOIN (SELECT * FROM payments WHERE voided_at IS NULL) p ON p.tenant_id = j.tenant_id
      WHERE COALESCE(j.tenant_id, p.tenant_id) = $1`
    const kpi = (await queryPg(kpiSql, [user.tenantId, range.from, range.to, compare.from, compare.to]))[0] as Record<string, string>

    const avgTicketSql = `
      SELECT COALESCE(AVG(i.total), 0) AS avg_ticket
      FROM invoices i WHERE i.tenant_id = $1 AND i.status <> 'VOID' AND i.created_at::date BETWEEN $2 AND $3`
    const avgTicket = Number((await queryPg(avgTicketSql, [user.tenantId, range.from, range.to]))[0]?.avg_ticket ?? 0)

    const woSql = `
      SELECT
        COUNT(*) FILTER (WHERE status = 'APPROVED') AS approved,
        COUNT(*) FILTER (WHERE status IN ('APPROVED','DECLINED')) AS total
      FROM work_orders WHERE tenant_id = $1 AND created_at::date BETWEEN $2 AND $3`
    const wo = (await queryPg(woSql, [user.tenantId, range.from, range.to]))[0] as Record<string, string>
    const closeRate = Number(wo.total) > 0 ? Math.round((Number(wo.approved) / Number(wo.total)) * 100) : 0

    return Response.json({
      revenue: Number(kpi.revenue),
      priorRevenue: Number(kpi.prior_revenue),
      jobCount: Number(kpi.job_count),
      priorJobCount: Number(kpi.prior_job_count),
      avgTicket: Math.round(avgTicket * 100) / 100,
      closeRate,
      range,
      compare,
    })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "/api/reports/kpis", "Failed")
  }
}
