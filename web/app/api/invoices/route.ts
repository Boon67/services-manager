/**
 * GET  /api/invoices — list invoices for the caller's tenant with customer, job,
 *                      and balance-due info.
 * POST /api/invoices — invoice a COMPLETED job. Two sources for the lines:
 *                      - If the job has an APPROVED work order, the invoice is
 *                        built from that work order's lines and totals, so the
 *                        bill always matches what the customer signed. Any
 *                        client-supplied lines are ignored.
 *                      - Otherwise the client supplies lines; price-book lines are
 *                        re-priced from the price book server-side.
 *                      Tax is a flat 8% demo rate — the real tax-jurisdiction lookup
 *                      is out of scope for this build (see PRD FR-INV2-005 / FR-BC-016).
 */

import { withTransaction, queryPg } from "@/lib/db"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

const DEMO_TAX_RATE = 0.08

interface LineItemInput {
  priceBookItemId?: string
  description: string
  quantity: number
  unitPrice: number
}

interface LineRow {
  price_book_item_id: string | null
  description: string
  quantity: number
  unit_price: number
}

const round2 = (n: number) => Math.round(n * 100) / 100

export async function GET() {
  try {
    const user = await requireAppUser()
    const rows = await queryPg(
      `SELECT
         i.invoice_id, i.invoice_number, i.status, i.subtotal, i.tax_amount, i.total, i.created_at,
         i.work_order_id, w.work_order_number,
         i.total - COALESCE(p.paid, 0) AS balance_due,
         c.name AS customer_name,
         j.job_type
       FROM invoices i
       JOIN customers c ON c.customer_id = i.customer_id
       JOIN jobs j ON j.job_id = i.job_id
       LEFT JOIN work_orders w ON w.work_order_id = i.work_order_id
       LEFT JOIN (SELECT invoice_id, SUM(amount) AS paid FROM payments WHERE tenant_id = $1 GROUP BY invoice_id) p
         ON p.invoice_id = i.invoice_id
       WHERE i.tenant_id = $1
       ORDER BY i.created_at DESC`,
      [user.tenantId],
    )
    return Response.json(rows)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    console.error("GET /api/invoices error:", e)
    return Response.json({ error: e instanceof Error ? e.message : "Failed to load invoices" }, { status: 500 })
  }
}

type BuildResult =
  | { error: string; status: number }
  | { invoiceId: string; invoiceNumber: string; subtotal: number; taxAmount: number; total: number; fromWorkOrder: boolean }

export async function POST(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const body = await req.json()
    const { jobId, lineItems } = body as { jobId: string; lineItems?: LineItemInput[] }

    if (!jobId) {
      return Response.json({ error: "jobId is required" }, { status: 400 })
    }

    const result: BuildResult = await withTransaction(async (query) => {
      // Locking the job serialises concurrent invoice attempts, so a job can
      // only be invoiced once (the loser sees INVOICED and gets a 409).
      const jobRows = await query<{ customer_id: string; status: string }>(
        "SELECT customer_id, status FROM jobs WHERE job_id = $1 AND tenant_id = $2 FOR UPDATE",
        [jobId, user.tenantId],
      )
      const job = jobRows[0]
      if (!job) return { error: "Job not found for this tenant", status: 404 }
      if (job.status === "INVOICED") return { error: "This job has already been invoiced.", status: 409 }
      if (job.status !== "COMPLETED") {
        return { error: `Only completed jobs can be invoiced (this job is ${job.status.toLowerCase()}).`, status: 409 }
      }

      // Required-approval gate: if this job has a work order, it must be
      // APPROVED, and its lines become the invoice. Jobs with no work order at
      // all keep the manual invoice flow.
      const workOrderRows = await query<{
        work_order_id: string
        status: string
        subtotal: string
        tax_amount: string
        total: string
      }>(
        `SELECT work_order_id, status, subtotal, tax_amount, total FROM work_orders
         WHERE job_id = $1 AND tenant_id = $2 ORDER BY created_at DESC LIMIT 1`,
        [jobId, user.tenantId],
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
          await query<{ price_book_item_id: string | null; description: string; quantity: string; unit_price: string }>(
            `SELECT price_book_item_id, description, quantity, unit_price FROM work_order_line_items
             WHERE work_order_id = $1 AND tenant_id = $2 ORDER BY line_item_id`,
            [workOrder.work_order_id, user.tenantId],
          )
        ).map((l) => ({ ...l, quantity: Number(l.quantity), unit_price: Number(l.unit_price) }))
        subtotal = Number(workOrder.subtotal)
        taxAmount = Number(workOrder.tax_amount)
        total = Number(workOrder.total)
      } else {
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

        // Never trust a client price for a price-book item.
        const ids = lineItems.map((li) => li.priceBookItemId).filter((id): id is string => !!id)
        const priceRows = ids.length
          ? await query<{ price_book_item_id: string; unit_price: string }>(
              `SELECT price_book_item_id, unit_price FROM price_book_items
               WHERE tenant_id = $1 AND is_active AND price_book_item_id = ANY($2::uuid[])`,
              [user.tenantId, ids],
            )
          : []
        const prices = new Map(priceRows.map((p) => [p.price_book_item_id, Number(p.unit_price)]))
        if (ids.some((id) => !prices.has(id))) return { error: "Unknown price book item", status: 400 }

        lines = lineItems.map((li) => ({
          price_book_item_id: li.priceBookItemId ?? null,
          description: li.description.trim(),
          quantity: li.quantity,
          unit_price: li.priceBookItemId ? prices.get(li.priceBookItemId)! : li.unitPrice,
        }))
        subtotal = round2(lines.reduce((sum, l) => sum + l.quantity * l.unit_price, 0))
        taxAmount = round2(subtotal * DEMO_TAX_RATE)
        total = round2(subtotal + taxAmount)
      }

      // Derive the next number from the highest existing suffix, not a row
      // count — invoices can be deleted (e.g. demo data cleanup), and a
      // count-based sequence collides with an already-taken number as soon
      // as the counts and the numbers drift apart.
      const invoiceNumberRows = await query<{ max_suffix: number | null }>(
        `SELECT MAX(substring(invoice_number FROM 'INV-(\\d+)')::int) AS max_suffix
         FROM invoices WHERE tenant_id = $1`,
        [user.tenantId],
      )
      const nextNumber = (invoiceNumberRows[0]?.max_suffix ?? 0) + 1
      const invoiceNumber = `INV-${String(nextNumber).padStart(4, "0")}`

      const invoiceRows = await query<{ invoice_id: string }>(
        `INSERT INTO invoices (tenant_id, job_id, customer_id, work_order_id, invoice_number, status, subtotal, tax_amount, total)
         VALUES ($1, $2, $3, $4, $5, 'SENT', $6, $7, $8)
         RETURNING invoice_id`,
        [user.tenantId, jobId, job.customer_id, workOrder?.work_order_id ?? null, invoiceNumber, subtotal, taxAmount, total],
      )
      const invoiceId = invoiceRows[0].invoice_id

      for (const l of lines) {
        await query(
          `INSERT INTO invoice_line_items (invoice_id, tenant_id, price_book_item_id, description, quantity, unit_price, line_total)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [invoiceId, user.tenantId, l.price_book_item_id, l.description, l.quantity, l.unit_price, round2(l.quantity * l.unit_price)],
        )
      }

      await query(`UPDATE jobs SET status = 'INVOICED', updated_at = now() WHERE job_id = $1 AND tenant_id = $2`, [
        jobId,
        user.tenantId,
      ])
      return { invoiceId, invoiceNumber, subtotal, taxAmount, total, fromWorkOrder: !!workOrder }
    })

    if ("error" in result) {
      return Response.json({ error: result.error }, { status: result.status })
    }
    return Response.json(result)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    console.error("POST /api/invoices error:", e)
    return Response.json({ error: e instanceof Error ? e.message : "Failed to create invoice" }, { status: 500 })
  }
}
