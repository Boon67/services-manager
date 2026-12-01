/**
 * Builds an invoice for a COMPLETED job inside the caller's transaction. Shared
 * by POST /api/invoices (office, manual) and the automatic draft created when a
 * job with an approved work order is completed.
 *
 * Two sources for the lines:
 *  - If the job has an APPROVED work order, its lines and totals are copied, so
 *    the bill always matches what the customer signed. Client lines are ignored.
 *  - Otherwise the caller supplies lines; price-book lines are re-priced
 *    server-side and member discounts apply.
 * Every new invoice starts as DRAFT until it is sent.
 */

import { setActor, type TxQuery } from "@/lib/db"
import { logAudit } from "@/lib/audit"
import { priceLineItems, companyToday } from "@/lib/pricing"
import type { AppUser } from "@/lib/auth"
import { nextNumber } from "@/lib/numbering"

export interface LineItemInput {
  priceBookItemId?: string
  description: string
  quantity: number
  unitPrice: number
}

/** A line as stored on the invoice, including the pricing snapshot. */
interface LineRow {
  price_book_item_id: string | null
  description: string
  quantity: number
  unit_price: number
  line_total: number
  list_price: number | null
  discount_pct: number
  agreement_id: string | null
  taxable: boolean
}

export type BuildResult =
  | { error: string; status: number }
  | { invoiceId: string; invoiceNumber: string; subtotal: number; taxAmount: number; total: number; fromWorkOrder: boolean }

type Actor = Pick<AppUser, "userId" | "tenantId" | "fullName">

export async function buildInvoiceForJob(
  query: TxQuery,
  actor: Actor,
  jobId: string,
  opts: { lineItems?: LineItemInput[]; taxRate: number; auto?: boolean },
): Promise<BuildResult> {
  const tenantId = actor.tenantId
  await setActor(query, actor.userId)
  // Locking the job serialises concurrent invoice attempts, so a job can only
  // be invoiced once (the loser sees INVOICED and gets a 409).
  const jobRows = await query<{ customer_id: string; status: string }>(
    "SELECT customer_id, status FROM jobs WHERE job_id = $1 AND tenant_id = $2 FOR UPDATE",
    [jobId, tenantId],
  )
  const job = jobRows[0]
  if (!job) return { error: "Job not found for this tenant", status: 404 }
  if (job.status === "INVOICED") return { error: "This job has already been invoiced.", status: 409 }
  if (job.status !== "COMPLETED") {
    return { error: `Only completed jobs can be invoiced (this job is ${job.status.toLowerCase()}).`, status: 409 }
  }

  const workOrderRows = await query<{ work_order_id: string; status: string; subtotal: string; tax_amount: string; total: string }>(
    `SELECT work_order_id, status, subtotal, tax_amount, total FROM work_orders
     WHERE job_id = $1 AND tenant_id = $2 ORDER BY created_at DESC LIMIT 1`,
    [jobId, tenantId],
  )
  const workOrder = workOrderRows[0]
  if (workOrder && workOrder.status !== "APPROVED") {
    return { error: "This job requires an approved work order before it can be invoiced.", status: 409 }
  }

  let lines: LineRow[]
  let subtotal: number
  let taxAmount: number
  let total: number

  if (workOrder) {
    lines = (
      await query<Record<keyof LineRow, string | boolean | null>>(
        `SELECT price_book_item_id, description, quantity, unit_price, line_total, list_price, discount_pct, agreement_id, taxable
         FROM work_order_line_items
         WHERE work_order_id = $1 AND tenant_id = $2 ORDER BY line_item_id`,
        [workOrder.work_order_id, tenantId],
      )
    ).map((l) => ({
      price_book_item_id: l.price_book_item_id as string | null,
      description: l.description as string,
      quantity: Number(l.quantity),
      unit_price: Number(l.unit_price),
      line_total: Number(l.line_total),
      list_price: l.list_price === null ? null : Number(l.list_price),
      discount_pct: Number(l.discount_pct ?? 0),
      agreement_id: l.agreement_id as string | null,
      taxable: l.taxable as boolean,
    }))
    subtotal = Number(workOrder.subtotal)
    taxAmount = Number(workOrder.tax_amount)
    total = Number(workOrder.total)
  } else {
    const lineItems = opts.lineItems
    if (!Array.isArray(lineItems) || lineItems.length === 0) {
      return { error: "At least one line item is required for a job without a work order", status: 400 }
    }
    const valid = lineItems.every(
      (li) =>
        li?.description?.trim() &&
        Number.isFinite(li.quantity) &&
        li.quantity > 0 &&
        Number.isFinite(li.unitPrice) &&
        li.unitPrice >= 0,
    )
    if (!valid) return { error: "Each line needs a description, a positive quantity and a non-negative price", status: 400 }

    const priced = await priceLineItems(tenantId, job.customer_id, await companyToday(), lineItems, query, opts.taxRate)
    lines = priced.lines.map((l) => ({
      price_book_item_id: l.priceBookItemId,
      description: l.description,
      quantity: l.quantity,
      unit_price: l.unitPrice,
      line_total: l.lineTotal,
      list_price: l.listPrice,
      discount_pct: l.discountPct,
      agreement_id: l.agreementId,
      taxable: l.taxable,
    }))
    subtotal = priced.subtotal
    taxAmount = priced.taxAmount
    total = priced.total
  }

  const invoiceNumber = await nextNumber(query, tenantId, "invoice")

  const invoiceRows = await query<{ invoice_id: string }>(
    `INSERT INTO invoices (tenant_id, job_id, customer_id, work_order_id, invoice_number, status, subtotal, tax_amount, total, auto_created)
     VALUES ($1, $2, $3, $4, $5, 'DRAFT', $6, $7, $8, $9)
     RETURNING invoice_id`,
    [tenantId, jobId, job.customer_id, workOrder?.work_order_id ?? null, invoiceNumber, subtotal, taxAmount, total, !!opts.auto],
  )
  const invoiceId = invoiceRows[0].invoice_id

  for (const l of lines) {
    await query(
      `INSERT INTO invoice_line_items
         (invoice_id, tenant_id, price_book_item_id, description, quantity, unit_price, line_total, list_price, discount_pct, agreement_id, taxable)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [invoiceId, tenantId, l.price_book_item_id, l.description, l.quantity, l.unit_price, l.line_total, l.list_price, l.discount_pct, l.agreement_id, l.taxable],
    )
  }

  await query(`UPDATE jobs SET status = 'INVOICED', updated_at = now() WHERE job_id = $1 AND tenant_id = $2`, [jobId, tenantId])
  await logAudit(
    actor,
    { action: opts.auto ? "invoice.auto_draft" : "invoice.create", entityType: "invoice", entityId: invoiceId, details: { invoiceNumber, jobId, total } },
    query,
  )
  return { invoiceId, invoiceNumber, subtotal, taxAmount, total, fromWorkOrder: !!workOrder }
}

/**
 * Auto-draft hook: if the job is COMPLETED and its latest work order is
 * APPROVED, create the draft invoice now. Silently does nothing otherwise
 * (no work order yet, not signed, already invoiced) — those jobs stay in the
 * office's "Ready to invoice" list.
 */
export async function autoDraftIfReady(query: TxQuery, actor: Actor, jobId: string, taxRate: number) {
  const rows = await query<{ ready: boolean }>(
    `SELECT (j.status = 'COMPLETED' AND w.status = 'APPROVED') AS ready
       FROM jobs j
       LEFT JOIN LATERAL (SELECT status FROM work_orders WHERE job_id = j.job_id AND tenant_id = j.tenant_id
                           ORDER BY created_at DESC LIMIT 1) w ON true
      WHERE j.job_id = $1 AND j.tenant_id = $2`,
    [jobId, actor.tenantId],
  )
  if (!rows[0]?.ready) return null
  const result = await buildInvoiceForJob(query, actor, jobId, { taxRate, auto: true })
  return "error" in result ? null : result
}
