/**
 * POST /api/payments/:id/void — { reason } — mark a payment as entered in error
 * (bounced check, wrong amount, duplicate). The row is kept for the record; the
 * invoice's status is recalculated from the remaining payments.
 */

import { withTransaction } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { invoiceStatusFor } from "@/lib/payments"

export const dynamic = "force-dynamic"

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const { id } = await params
    const body = await req.json().catch(() => ({}))
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : ""
    if (!reason) return Response.json({ error: "A reason is required to void a payment." }, { status: 400 })

    const result = await withTransaction(async (query) => {
      const rows = await query<{ invoice_id: string; amount: string; voided_at: string | null }>(
        "SELECT invoice_id, amount, voided_at FROM payments WHERE payment_id = $1 AND tenant_id = $2",
        [id, user.tenantId],
      )
      const payment = rows[0]
      if (!payment) return { error: "Payment not found", status: 404 } as const
      if (payment.voided_at) return { error: "Payment is already voided.", status: 409 } as const

      const inv = await query<{ total: string; status: string; invoice_number: string }>(
        "SELECT total, status, invoice_number FROM invoices WHERE invoice_id = $1 AND tenant_id = $2 FOR UPDATE",
        [payment.invoice_id, user.tenantId],
      )
      if (inv[0].status === "VOID") return { error: "Invoice is void.", status: 409 } as const

      await query(
        "UPDATE payments SET voided_at = now(), voided_by = $2, void_reason = $3 WHERE payment_id = $1",
        [id, user.userId, reason],
      )
      const paid = await query<{ paid: string }>(
        "SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE invoice_id = $1 AND voided_at IS NULL",
        [payment.invoice_id],
      )
      const newStatus = invoiceStatusFor(Number(inv[0].total), Number(paid[0].paid))
      await query("UPDATE invoices SET status = $2, updated_at = now() WHERE invoice_id = $1", [payment.invoice_id, newStatus])
      await logAudit(user, {
        action: "payment.void",
        entityType: "invoice",
        entityId: payment.invoice_id,
        details: { invoiceNumber: inv[0].invoice_number, paymentId: id, amount: Number(payment.amount), reason },
      }, query)
      return { ok: true, invoiceStatus: newStatus } as const
    })
    if ("error" in result) return Response.json({ error: result.error }, { status: result.status })
    return Response.json(result)
  } catch (e) {
    return handleRouteError(e, "POST /api/payments/[id]/void", "Failed to void payment")
  }
}
