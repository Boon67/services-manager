/** GET /api/invoices/:id — full invoice for viewing/printing: lines, customer, service address, payments, deliveries. */

import { getInvoiceDetail } from "@/lib/invoice-data"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"

export const dynamic = "force-dynamic"

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["DISPATCHER", "OFFICE_MANAGER", "OWNER"])
    const { id } = await params

    const invoice = await getInvoiceDetail(user.tenantId, id)
    if (!invoice) return Response.json({ error: "Invoice not found" }, { status: 404 })
    return Response.json(invoice)
  } catch (e) {
    return handleRouteError(e, "GET /api/invoices/[id]", "Failed to load invoice")
  }
}
