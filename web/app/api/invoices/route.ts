/**
 * GET  /api/invoices — list invoices for the caller's tenant with customer, job,
 *                      and balance-due info.
 * POST /api/invoices — invoice a COMPLETED job as a DRAFT (see lib/invoice-build.ts).
 *                      Tax uses the company rate from Settings.
 */

import { withTransaction, queryPg } from "@/lib/db"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"
import { getTaxRate } from "@/lib/tenant"
import { buildInvoiceForJob, type LineItemInput } from "@/lib/invoice-build"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const user = await requireAppUser()
    const rows = await queryPg(
      `SELECT
         i.invoice_id, i.invoice_number, i.status, i.subtotal, i.tax_amount, i.total, i.created_at,
         i.sent_at, i.sent_via, i.auto_created, c.email AS customer_email,
         i.work_order_id, w.work_order_number,
         i.total - COALESCE(p.paid, 0) AS balance_due,
         c.name AS customer_name,
         j.job_type
       FROM invoices i
       JOIN customers c ON c.customer_id = i.customer_id
       JOIN jobs j ON j.job_id = i.job_id
       LEFT JOIN work_orders w ON w.work_order_id = i.work_order_id
       LEFT JOIN (SELECT invoice_id, SUM(amount) AS paid FROM payments WHERE tenant_id = $1 AND voided_at IS NULL GROUP BY invoice_id) p
         ON p.invoice_id = i.invoice_id
       WHERE i.tenant_id = $1
       ORDER BY i.created_at DESC`,
      [user.tenantId],
    )
    return Response.json(rows)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "GET /api/invoices", "Failed to load invoices")
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const body = await req.json()
    const { jobId, lineItems } = body as { jobId: string; lineItems?: LineItemInput[] }

    if (!jobId) {
      return Response.json({ error: "jobId is required" }, { status: 400 })
    }

    const taxRate = await getTaxRate()
    const result = await withTransaction((query) => buildInvoiceForJob(query, user, jobId, { lineItems, taxRate }))

    if ("error" in result) {
      return Response.json({ error: result.error }, { status: result.status })
    }
    return Response.json(result)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "POST /api/invoices", "Failed to create invoice")
  }
}
