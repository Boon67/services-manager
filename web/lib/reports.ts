/** Dashboard KPIs, kept out of the route so they can be tested against a real database. */

import type { TxQuery } from "@/lib/db"

export interface Range { from: string; to: string }
export interface Kpis {
  revenue: number; priorRevenue: number; jobCount: number; priorJobCount: number; avgTicket: number; closeRate: number
}

export async function computeKpis(query: TxQuery, tenantId: string, range: Range, compare: Range, tz: string): Promise<Kpis> {
  const params = [tenantId, range.from, range.to, compare.from, compare.to, tz]
  // Each figure is its own aggregate. (Joining jobs to payments here once
  // multiplied revenue by the number of jobs.) Revenue is live payments by the
  // day they were received. A job counts on the day it first reached
  // COMPLETED, and only if it is still completed or invoiced.
  const sql = `
    WITH done AS (
      SELECT (MIN(h.changed_at) AT TIME ZONE $6)::date AS d
        FROM jobs j JOIN job_status_history h ON h.job_id = j.job_id AND h.new_status = 'COMPLETED'
       WHERE j.tenant_id = $1 AND j.status IN ('COMPLETED','INVOICED')
       GROUP BY j.job_id
    )
    SELECT
      (SELECT COALESCE(SUM(amount), 0) FROM payments
        WHERE tenant_id = $1 AND voided_at IS NULL AND received_on BETWEEN $2 AND $3) AS revenue,
      (SELECT COALESCE(SUM(amount), 0) FROM payments
        WHERE tenant_id = $1 AND voided_at IS NULL AND received_on BETWEEN $4 AND $5) AS prior_revenue,
      (SELECT COUNT(*) FROM done WHERE d BETWEEN $2 AND $3) AS job_count,
      (SELECT COUNT(*) FROM done WHERE d BETWEEN $4 AND $5) AS prior_job_count,
      (SELECT COALESCE(AVG(total), 0) FROM invoices
        WHERE tenant_id = $1 AND status <> 'VOID' AND (created_at AT TIME ZONE $6)::date BETWEEN $2 AND $3) AS avg_ticket,
      (SELECT COUNT(*) FROM work_orders
        WHERE tenant_id = $1 AND status = 'APPROVED' AND (created_at AT TIME ZONE $6)::date BETWEEN $2 AND $3) AS wo_approved,
      (SELECT COUNT(*) FROM work_orders
        WHERE tenant_id = $1 AND status IN ('APPROVED','DECLINED') AND (created_at AT TIME ZONE $6)::date BETWEEN $2 AND $3) AS wo_decided`
  const kpi = (await query<Record<string, string>>(sql, params))[0]
  const decided = Number(kpi.wo_decided)
  return {
    revenue: Number(kpi.revenue),
    priorRevenue: Number(kpi.prior_revenue),
    jobCount: Number(kpi.job_count),
    priorJobCount: Number(kpi.prior_job_count),
    avgTicket: Math.round(Number(kpi.avg_ticket) * 100) / 100,
    closeRate: decided > 0 ? Math.round((Number(kpi.wo_approved) / decided) * 100) : 0,
  }
}
