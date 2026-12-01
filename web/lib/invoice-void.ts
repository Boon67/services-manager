/**
 * Void an invoice issued in error. Only allowed with no live payments; the job
 * goes back to COMPLETED so a corrected invoice can be created. Run inside the
 * caller's transaction.
 */

import { setActor, type TxQuery } from "@/lib/db"
import { logAudit } from "@/lib/audit"
import type { AppUser } from "@/lib/auth"

export type VoidResult = { ok: true } | { error: string; status: 404 | 409 }

export async function voidInvoice(
  query: TxQuery, actor: Pick<AppUser, "userId" | "tenantId" | "fullName">, id: string, reason: string,
): Promise<VoidResult> {
  await setActor(query, actor.userId)
  const rows = await query<{ status: string; invoice_number: string; job_id: string; total: string }>(
    "SELECT status, invoice_number, job_id, total FROM invoices WHERE invoice_id = $1 AND tenant_id = $2 FOR UPDATE",
    [id, actor.tenantId],
  )
  const inv = rows[0]
  if (!inv) return { error: "Invoice not found", status: 404 } as const
  if (inv.status === "VOID") return { error: "Invoice is already void.", status: 409 } as const

  const live = await query<{ n: string }>(
    "SELECT COUNT(*) AS n FROM payments WHERE invoice_id = $1 AND tenant_id = $2 AND voided_at IS NULL",
    [id, actor.tenantId],
  )
  if (Number(live[0].n) > 0) {
    return { error: "This invoice has payments recorded. Void the payments first, then void the invoice.", status: 409 } as const
  }

  await query(
    `UPDATE invoices SET status = 'VOID', voided_at = now(), voided_by = $3, void_reason = $4, updated_at = now()
      WHERE invoice_id = $1 AND tenant_id = $2`,
    [id, actor.tenantId, actor.userId, reason],
  )
  await query(
    "UPDATE jobs SET status = 'COMPLETED', updated_at = now() WHERE job_id = $1 AND tenant_id = $2 AND status = 'INVOICED'",
    [inv.job_id, actor.tenantId],
  )
  await logAudit(actor, {
    action: "invoice.void",
    entityType: "invoice",
    entityId: id,
    details: { invoiceNumber: inv.invoice_number, total: Number(inv.total), reason },
  }, query)
  return { ok: true } as const
}
