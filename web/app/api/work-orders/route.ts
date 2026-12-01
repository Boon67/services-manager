/**
 * GET   /api/work-orders?jobId=... — list work orders for the caller's tenant,
 *                                     optionally filtered to one job.
 * POST  /api/work-orders            — create a DRAFT work order for a job with
 *                                     itemized line items (from the price book or
 *                                     custom). Computes subtotal/tax/total and a
 *                                     snapshotted authorization statement.
 * PATCH /api/work-orders            — two actions, both gated by current status:
 *                                     - update line items on a DRAFT/SENT work order
 *                                     - capture customer approval (drawn signature +
 *                                       typed name) or a decline
 *
 * Approval is captured in person, on the technician's phone — see
 * mobile/lib/screens/signature_capture_screen.dart. This is a good-practice
 * signature capture (immutable snapshot + signature image + typed name +
 * timestamp), not a lawyer-reviewed e-signature-compliance implementation.
 * See DEMO_STATUS.md.
 */

import { withTransaction, queryPg, type TxQuery } from "@/lib/db"
import { logAudit } from "@/lib/audit"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"
import { getTaxRate } from "@/lib/tenant"
import { priceLineItems, companyToday, type PricedLine } from "@/lib/pricing"
import { autoDraftIfReady } from "@/lib/invoice-build"
import { nextNumber } from "@/lib/numbering"

export const dynamic = "force-dynamic"


async function insertLine(query: TxQuery, workOrderId: string, tenantId: string, li: PricedLine) {
  await query(
    `INSERT INTO work_order_line_items
       (work_order_id, tenant_id, price_book_item_id, description, quantity, unit_price, line_total, list_price, discount_pct, agreement_id, taxable)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [workOrderId, tenantId, li.priceBookItemId, li.description, li.quantity, li.unitPrice, li.lineTotal, li.listPrice, li.discountPct, li.agreementId, li.taxable],
  )
}

/** Data-URL PNGs from the mobile pad are ~20-80 KB; cap well above that. */
const MAX_SIGNATURE_BYTES = 500_000

/**
 * The authorization statement the customer signs. Regenerated whenever the
 * totals change so the signed text always matches the signed amount.
 */
function buildTermsText(companyName: string, workOrderNumber: string, total: number): string {
  return (
    `I authorize ${companyName} to perform the work described in ${workOrderNumber} at the price(s) listed ` +
    `below (total $${total.toFixed(2)}, including estimated tax). I understand this constitutes an agreement ` +
    `to pay this amount upon completion of the work.`
  )
}

function isValidLine(li: LineItemInput): boolean {
  return (
    typeof li?.description === "string" &&
    li.description.trim().length > 0 &&
    Number.isFinite(li.quantity) &&
    li.quantity > 0 &&
    Number.isFinite(li.unitPrice) &&
    li.unitPrice >= 0
  )
}


interface LineItemInput {
  priceBookItemId?: string
  description: string
  quantity: number
  unitPrice: number
}

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    const { searchParams } = new URL(req.url)
    const jobId = searchParams.get("jobId")

    // The signature image is only returned when scoped to one job, so the
    // all-work-orders list stays light.
    const rows = await queryPg<{ work_order_id: string } & Record<string, unknown>>(
      `SELECT
         w.work_order_id, w.work_order_number, w.status, w.subtotal, w.tax_amount, w.total,
         w.terms_text, ${jobId ? "w.signature_image," : ""} w.approved_by_name, w.approved_at, w.created_at,
         c.name AS customer_name,
         j.job_id, j.job_type, j.status AS job_status
       FROM work_orders w
       JOIN customers c ON c.customer_id = w.customer_id
       JOIN jobs j ON j.job_id = w.job_id
       WHERE w.tenant_id = $1 ${jobId ? "AND w.job_id = $2" : ""}
       ORDER BY w.created_at DESC`,
      jobId ? [user.tenantId, jobId] : [user.tenantId],
    )

    const ids = rows.map((r) => r.work_order_id)
    const lines = ids.length
      ? await queryPg<{ work_order_id: string }>(
          `SELECT work_order_id, line_item_id, price_book_item_id, description, quantity, unit_price, line_total
           FROM work_order_line_items
           WHERE tenant_id = $1 AND work_order_id = ANY($2::uuid[])
           ORDER BY line_item_id`,
          [user.tenantId, ids],
        )
      : []
    const byWorkOrder = new Map<string, unknown[]>()
    for (const l of lines) {
      const list = byWorkOrder.get(l.work_order_id) ?? []
      list.push(l)
      byWorkOrder.set(l.work_order_id, list)
    }
    return Response.json(rows.map((r) => ({ ...r, line_items: byWorkOrder.get(r.work_order_id) ?? [] })))
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "GET /api/work-orders", "Failed to load work orders")
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["TECHNICIAN", "DISPATCHER", "OFFICE_MANAGER", "OWNER"])
    const body = await req.json()
    const { jobId, lineItems } = body as { jobId: string; lineItems: LineItemInput[] }

    if (!jobId || !Array.isArray(lineItems) || lineItems.length === 0) {
      return Response.json({ error: "jobId and at least one line item are required" }, { status: 400 })
    }
    if (!lineItems.every(isValidLine)) {
      return Response.json({ error: "Each line needs a description, a positive quantity and a non-negative price" }, { status: 400 })
    }

    const jobRows = await queryPg<{ customer_id: string; status: string }>(
      "SELECT customer_id, status FROM jobs WHERE job_id = $1 AND tenant_id = $2",
      [jobId, user.tenantId],
    )
    const customerId = jobRows[0]?.customer_id
    if (!customerId) {
      return Response.json({ error: "Job not found for this tenant" }, { status: 404 })
    }
    if (jobRows[0].status === "CANCELLED" || jobRows[0].status === "INVOICED") {
      return Response.json({ error: `Cannot create a work order for a ${jobRows[0].status.toLowerCase()} job.` }, { status: 409 })
    }

    // Price-book lines are re-priced server-side, with any active agreement's member discount.
    const priced = await priceLineItems(user.tenantId, customerId, await companyToday(), lineItems, queryPg, await getTaxRate())
    const { subtotal, taxAmount, total } = priced

    const workOrderId = await withTransaction(async (query) => {
      const workOrderNumber = await nextNumber(query, user.tenantId, "workOrder")

      const tenantRows = await query<{ company_name: string }>("SELECT company_name FROM tenants WHERE tenant_id = $1", [
        user.tenantId,
      ])
      const companyName = tenantRows[0]?.company_name ?? "the company"
      const termsText = buildTermsText(companyName, workOrderNumber, total)

      const woRows = await query<{ work_order_id: string }>(
        `INSERT INTO work_orders
           (tenant_id, job_id, customer_id, work_order_number, status, subtotal, tax_amount, total, terms_text, created_by)
         VALUES ($1, $2, $3, $4, 'DRAFT', $5, $6, $7, $8, $9)
         RETURNING work_order_id`,
        [user.tenantId, jobId, customerId, workOrderNumber, subtotal, taxAmount, total, termsText, user.userId],
      )
      const newWorkOrderId = woRows[0]?.work_order_id

      for (const li of priced.lines) {
        await insertLine(query, newWorkOrderId, user.tenantId, li)
      }

      return newWorkOrderId
    })

    return Response.json({ workOrderId, subtotal, taxAmount, total })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "POST /api/work-orders", "Failed to create work order")
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireAppUser()
    const body = await req.json()
    const { workOrderId, action, lineItems, signatureImage, approvedByName } = body as {
      workOrderId: string
      action: "update" | "approve" | "decline"
      lineItems?: LineItemInput[]
      signatureImage?: string
      approvedByName?: string
    }

    if (!workOrderId || !action) {
      return Response.json({ error: "workOrderId and action are required" }, { status: 400 })
    }

    const existingRows = await queryPg<{ status: string; work_order_number: string; customer_id: string }>(
      "SELECT status, work_order_number, customer_id FROM work_orders WHERE work_order_id = $1 AND tenant_id = $2",
      [workOrderId, user.tenantId],
    )
    const existing = existingRows[0]
    if (!existing) {
      return Response.json({ error: "Work order not found for this tenant" }, { status: 404 })
    }
    const alreadyFinal = Response.json(
      { error: `This work order is already ${existing.status.toLowerCase()} and can no longer be changed.` },
      { status: 409 },
    )
    if (existing.status === "APPROVED" || existing.status === "DECLINED") {
      return alreadyFinal
    }

    if (action === "update") {
      if (!Array.isArray(lineItems) || lineItems.length === 0) {
        return Response.json({ error: "At least one line item is required" }, { status: 400 })
      }
      if (!lineItems.every(isValidLine)) {
        return Response.json({ error: "Each line needs a description, a positive quantity and a non-negative price" }, { status: 400 })
      }
      const priced = await priceLineItems(user.tenantId, existing.customer_id, await companyToday(), lineItems, queryPg, await getTaxRate())
      const { subtotal, taxAmount, total } = priced

      const updated = await withTransaction(async (query) => {
        const tenantRows = await query<{ company_name: string }>("SELECT company_name FROM tenants WHERE tenant_id = $1", [
          user.tenantId,
        ])
        const termsText = buildTermsText(tenantRows[0]?.company_name ?? "the company", existing.work_order_number, total)
        // Status predicate in the UPDATE guards against a concurrent approve.
        const woRows = await query<{ work_order_id: string }>(
          `UPDATE work_orders
           SET subtotal = $1, tax_amount = $2, total = $3, terms_text = $4, status = 'SENT', updated_at = now()
           WHERE work_order_id = $5 AND tenant_id = $6 AND status IN ('DRAFT', 'SENT')
           RETURNING work_order_id`,
          [subtotal, taxAmount, total, termsText, workOrderId, user.tenantId],
        )
        if (!woRows[0]) return false
        await query("DELETE FROM work_order_line_items WHERE work_order_id = $1 AND tenant_id = $2", [workOrderId, user.tenantId])
        for (const li of priced.lines) {
          await insertLine(query, workOrderId, user.tenantId, li)
        }
        return true
      })
      return updated ? Response.json({ ok: true, subtotal, taxAmount, total }) : alreadyFinal
    }

    if (action === "approve") {
      if (!signatureImage || !approvedByName?.trim()) {
        return Response.json({ error: "signatureImage and approvedByName are required to approve" }, { status: 400 })
      }
      if (!signatureImage.startsWith("data:image/png;base64,") || signatureImage.length > MAX_SIGNATURE_BYTES) {
        return Response.json({ error: "signatureImage must be a PNG data URL under 500 KB" }, { status: 400 })
      }
      const taxRate = await getTaxRate()
      const approved = await withTransaction(async (query) => {
        const rows = await query<{ job_id: string }>(
          `UPDATE work_orders
           SET status = 'APPROVED', signature_image = $1, approved_by_name = $2, approved_at = now(), updated_at = now()
           WHERE work_order_id = $3 AND tenant_id = $4 AND status IN ('DRAFT', 'SENT')
           RETURNING job_id`,
          [signatureImage, approvedByName.trim(), workOrderId, user.tenantId],
        )
        if (!rows[0]) return null
        await logAudit(user, { action: "work_order.approve", entityType: "work_order", entityId: workOrderId, details: { signedBy: approvedByName.trim() } }, query)
        // Signed after the job was already completed: draft the invoice now.
        const draft = await autoDraftIfReady(query, user, rows[0].job_id, taxRate)
        return { ok: true, draftInvoice: draft ? { invoiceId: draft.invoiceId, invoiceNumber: draft.invoiceNumber } : null }
      })
      return approved ? Response.json(approved) : alreadyFinal
    }

    if (action === "decline") {
      const rows = await queryPg(
        `UPDATE work_orders SET status = 'DECLINED', updated_at = now()
         WHERE work_order_id = $1 AND tenant_id = $2 AND status IN ('DRAFT', 'SENT')
         RETURNING work_order_id`,
        [workOrderId, user.tenantId],
      )
      if (rows[0]) await logAudit(user, { action: "work_order.decline", entityType: "work_order", entityId: workOrderId })
      return rows[0] ? Response.json({ ok: true }) : alreadyFinal
    }

    return Response.json({ error: "Unknown action" }, { status: 400 })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "PATCH /api/work-orders", "Failed to update work order")
  }
}
