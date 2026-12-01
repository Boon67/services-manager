/**
 * POST /api/invoices/:id/void — { reason } — cancel an invoice issued in error
 * (wrong lines, wrong customer, duplicate). The invoice keeps its number and
 * stays on record as VOID; reports ignore it. The job goes back to COMPLETED so
 * a corrected invoice can be created.
 *
 * Only allowed with no live payments — void those first, so money is never
 * left attached to a cancelled invoice.
 */

import { withTransaction } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { voidInvoice } from "@/lib/invoice-void"

export const dynamic = "force-dynamic"

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const { id } = await params
    const body = await req.json().catch(() => ({}))
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : ""
    if (!reason) return Response.json({ error: "A reason is required to void an invoice." }, { status: 400 })

    const result = await withTransaction((query) => voidInvoice(query, user, id, reason))
    if ("error" in result) return Response.json({ error: result.error }, { status: result.status })
    return Response.json(result)
  } catch (e) {
    return handleRouteError(e, "POST /api/invoices/[id]/void", "Failed to void invoice")
  }
}
