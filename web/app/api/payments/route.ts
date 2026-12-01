/**
 * Payments are recorded manually by office staff — cash, check, a card taken on an
 * external terminal, ACH, or other. No card data ever touches this app; for card
 * payments store the terminal's receipt/approval number as `reference`.
 *
 *   GET  /api/payments?invoiceId=…  — payments on an invoice (including voided)
 *   POST /api/payments              — { invoiceId, amount, paymentMethod, reference?, receivedOn?, note? }
 *
 * Recording a payment moves the invoice to PARTIALLY_PAID or PAID based on the
 * running total of non-voided payments. See ./[id]/void for corrections.
 */

import { queryPg, withTransaction } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { invoiceStatusFor } from "@/lib/payments"
import { companyToday } from "@/lib/pricing"

export const dynamic = "force-dynamic"

const PAYMENT_METHODS = ["CASH", "CHECK", "CARD", "ACH", "OTHER"]

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const invoiceId = new URL(req.url).searchParams.get("invoiceId")
    if (!invoiceId) return Response.json({ error: "invoiceId is required" }, { status: 400 })
    const rows = await queryPg(
      `SELECT p.payment_id, p.amount, p.payment_method, p.reference, p.note, p.received_on, p.captured_at,
              p.voided_at, p.void_reason, rb.full_name AS recorded_by_name, vb.full_name AS voided_by_name
         FROM payments p
         LEFT JOIN users rb ON rb.user_id = p.recorded_by
         LEFT JOIN users vb ON vb.user_id = p.voided_by
        WHERE p.invoice_id = $1 AND p.tenant_id = $2
        ORDER BY p.captured_at`,
      [invoiceId, user.tenantId],
    )
    return Response.json(rows)
  } catch (e) {
    return handleRouteError(e, "GET /api/payments", "Failed to load payments")
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const body = await req.json().catch(() => ({}))
    const { invoiceId, amount, paymentMethod } = body as { invoiceId?: string; amount?: number; paymentMethod?: string }
    const reference = typeof body.reference === "string" ? body.reference.trim().slice(0, 100) || null : null
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) || null : null
    const receivedOn = typeof body.receivedOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.receivedOn) ? body.receivedOn : null

    const numericAmount = Math.round(Number(amount) * 100) / 100
    if (!invoiceId || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      return Response.json({ error: "invoiceId and a positive amount are required" }, { status: 400 })
    }
    if (!paymentMethod || !PAYMENT_METHODS.includes(paymentMethod)) {
      return Response.json({ error: `Payment method must be one of ${PAYMENT_METHODS.join(", ")}.` }, { status: 400 })
    }
    if (paymentMethod === "CHECK" && !reference) {
      return Response.json({ error: "Enter the check number as the reference." }, { status: 400 })
    }

    const result = await withTransaction(async (query) => {
      // Lock the invoice row so concurrent payments compute the balance serially.
      const invoiceRows = await query<{ total: string; status: string; invoice_number: string; sent_at: Date | null }>(
        "SELECT total, status, invoice_number, sent_at FROM invoices WHERE invoice_id = $1 AND tenant_id = $2 FOR UPDATE",
        [invoiceId, user.tenantId],
      )
      const invoice = invoiceRows[0]
      if (!invoice) return { error: "Invoice not found", status: 404 } as const
      if (invoice.status === "PAID" || invoice.status === "VOID") {
        return { error: `Invoice is already ${invoice.status.toLowerCase()}.`, status: 409 } as const
      }

      const paidRows = await query<{ paid: string }>(
        "SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE invoice_id = $1 AND tenant_id = $2 AND voided_at IS NULL",
        [invoiceId, user.tenantId],
      )
      const balance = Number(invoice.total) - Number(paidRows[0]?.paid ?? 0)
      if (numericAmount > balance + 0.005) {
        return { error: `Payment exceeds the balance due ($${balance.toFixed(2)}).`, status: 400 } as const
      }

      const rows = await query<{ payment_id: string }>(
        `INSERT INTO payments (tenant_id, invoice_id, amount, payment_method, reference, note, received_on, recorded_by)
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::date, $9::date), $8)
         RETURNING payment_id`,
        [user.tenantId, invoiceId, numericAmount, paymentMethod, reference, note, receivedOn, user.userId, await companyToday()],
      )
      const remaining = Math.round((balance - numericAmount) * 100) / 100
      const newStatus = invoiceStatusFor(Number(invoice.total), Number(invoice.total) - remaining, invoice.sent_at !== null)
      await query(`UPDATE invoices SET status = $1, updated_at = now() WHERE invoice_id = $2 AND tenant_id = $3`, [
        newStatus,
        invoiceId,
        user.tenantId,
      ])
      await logAudit(user, {
        action: "payment.record",
        entityType: "invoice",
        entityId: invoiceId,
        details: { invoiceNumber: invoice.invoice_number, paymentId: rows[0].payment_id, amount: numericAmount, method: paymentMethod, reference },
      }, query)
      return { paymentId: rows[0]?.payment_id, invoiceStatus: newStatus, balanceDue: Math.max(remaining, 0) } as const
    })

    if ("error" in result) {
      return Response.json({ error: result.error }, { status: result.status })
    }
    return Response.json(result)
  } catch (e) {
    return handleRouteError(e, "POST /api/payments", "Failed to record payment")
  }
}
