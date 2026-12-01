/**
 * POST /api/payments — capture a mock payment against an invoice and advance its
 * state to PARTIALLY_PAID or PAID based on the running total of payments. This is
 * NOT wired to a real payment processor — Stripe/10DLC are explicitly tabled per
 * product decision. The payment row is real (persisted, drives the owner
 * dashboard's revenue numbers), but no card network is involved. The
 * `payment_method` is constrained to MOCK/CARD/CHECK/CASH at the schema level
 * specifically so this can never be mistaken for a real card transaction in the data.
 */

import { withTransaction } from "@/lib/db"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

const PAYMENT_METHODS = ["MOCK", "CARD", "CHECK", "CASH"]

export async function POST(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const body = await req.json()
    const { invoiceId, amount, paymentMethod } = body as { invoiceId: string; amount: number; paymentMethod?: string }

    const numericAmount = Number(amount)
    if (!invoiceId || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      return Response.json({ error: "invoiceId and a positive amount are required" }, { status: 400 })
    }
    const method = paymentMethod ?? "MOCK"
    if (!PAYMENT_METHODS.includes(method)) {
      return Response.json({ error: "Unsupported payment method" }, { status: 400 })
    }

    const result = await withTransaction(async (query) => {
      // Lock the invoice row so concurrent payments compute the balance serially.
      const invoiceRows = await query<{ total: string; status: string }>(
        "SELECT total, status FROM invoices WHERE invoice_id = $1 AND tenant_id = $2 FOR UPDATE",
        [invoiceId, user.tenantId],
      )
      const invoice = invoiceRows[0]
      if (!invoice) return { error: "Invoice not found for this tenant", status: 404 } as const
      if (invoice.status === "PAID" || invoice.status === "VOID") {
        return { error: `Invoice is already ${invoice.status.toLowerCase()}.`, status: 409 } as const
      }

      const paidRows = await query<{ paid: string }>(
        "SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE invoice_id = $1 AND tenant_id = $2",
        [invoiceId, user.tenantId],
      )
      const balance = Number(invoice.total) - Number(paidRows[0]?.paid ?? 0)
      if (numericAmount > balance + 0.005) {
        return { error: `Payment exceeds the balance due ($${balance.toFixed(2)}).`, status: 400 } as const
      }

      const rows = await query<{ payment_id: string }>(
        `INSERT INTO payments (tenant_id, invoice_id, amount, payment_method)
         VALUES ($1, $2, $3, $4)
         RETURNING payment_id`,
        [user.tenantId, invoiceId, numericAmount, method],
      )
      const remaining = Math.round((balance - numericAmount) * 100) / 100
      const newStatus = remaining <= 0 ? "PAID" : "PARTIALLY_PAID"
      await query(`UPDATE invoices SET status = $1, updated_at = now() WHERE invoice_id = $2 AND tenant_id = $3`, [
        newStatus,
        invoiceId,
        user.tenantId,
      ])
      return { paymentId: rows[0]?.payment_id, invoiceStatus: newStatus, balanceDue: Math.max(remaining, 0) } as const
    })

    if ("error" in result) {
      return Response.json({ error: result.error }, { status: result.status })
    }
    return Response.json({ ...result, mocked: true })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    console.error("POST /api/payments error:", e)
    return Response.json({ error: e instanceof Error ? e.message : "Failed to capture payment" }, { status: 500 })
  }
}
