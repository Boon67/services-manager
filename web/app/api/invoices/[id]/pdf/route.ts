/** GET /api/invoices/:id/pdf — the invoice as a PDF download (same file that is emailed). */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { getInvoiceDetail } from "@/lib/invoice-data"
import { renderInvoicePdf } from "@/lib/invoice-pdf"
import { getCompany } from "@/lib/tenant"

export const dynamic = "force-dynamic"

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["DISPATCHER", "OFFICE_MANAGER", "OWNER"])
    const { id } = await params
    const [invoice, company] = await Promise.all([getInvoiceDetail(user.tenantId, id), getCompany()])
    if (!invoice || !company) return Response.json({ error: "Invoice not found" }, { status: 404 })
    const pdf = await renderInvoicePdf(invoice, company)
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${invoice.invoice_number}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    })
  } catch (e) {
    return handleRouteError(e, "GET /api/invoices/[id]/pdf", "Failed to build invoice PDF")
  }
}
