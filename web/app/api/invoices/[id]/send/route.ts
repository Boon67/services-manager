/**
 * POST /api/invoices/:id/send — deliver an invoice to the customer. Office/owner.
 *   { channel: "EMAIL", to?, message? } — emails the PDF (to defaults to the customer's email)
 *   { channel: "MANUAL", note? }        — record that it was handed over / mailed by post
 * A DRAFT invoice becomes SENT on success; already-sent invoices can be re-sent.
 * Every attempt, including failures, is logged in invoice_deliveries.
 */

import { queryPg } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError, HttpError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { str, oneOf } from "@/lib/validate"
import { getCompany } from "@/lib/tenant"
import { getInvoiceDetail } from "@/lib/invoice-data"
import { invoiceDates, renderInvoicePdf } from "@/lib/invoice-pdf"
import { EMAIL_RE, getEmailSettings, isReady, sendEmail, smtpErrorMessage } from "@/lib/email"
import { format } from "date-fns"

export const dynamic = "force-dynamic"

const currency = (n: number | string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n))

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const { id } = await params
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const channel = oneOf(b.channel, "Channel", ["EMAIL", "MANUAL"] as const, { required: true })!

    const [invoice, company] = await Promise.all([getInvoiceDetail(user.tenantId, id), getCompany()])
    if (!invoice || !company) return Response.json({ error: "Invoice not found" }, { status: 404 })
    if (invoice.status === "VOID") throw new HttpError(409, "This invoice is void.")

    const record = async (status: "SENT" | "FAILED", recipient: string | null, error: string | null) => {
      await queryPg(
        `INSERT INTO invoice_deliveries (tenant_id, invoice_id, channel, recipient, status, error, sent_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [user.tenantId, id, channel, recipient, status, error, user.userId],
      )
    }

    let recipient: string | null
    if (channel === "EMAIL") {
      if (!isReady(await getEmailSettings())) {
        throw new HttpError(409, "Email isn't set up yet. The owner can configure it in Settings → Email.")
      }
      recipient = str(b.to ?? invoice.customer_email, "Recipient email", { max: 200 })
      if (!recipient) throw new HttpError(400, "This customer has no email address. Add one on the customer page or enter it here.")
      if (!EMAIL_RE.test(recipient)) throw new HttpError(400, "That email address looks invalid.")
      const message = str(b.message, "Message", { max: 2000 })
      const { due } = invoiceDates({ created_at: invoice.created_at, sent_at: invoice.sent_at ?? new Date().toISOString() }, company)
      const balance = Math.max(0, Number(invoice.total) - Number(invoice.amount_paid))
      const signOff = [company.companyName, company.phone, company.email].filter(Boolean).join("\n")
      const text = [
        `Hello ${invoice.customer_name},`,
        "",
        message ?? `Thank you for choosing ${company.companyName}. Your invoice for ${invoice.job_type.toLowerCase()} is attached.`,
        "",
        `Invoice: ${invoice.invoice_number}`,
        `Total: ${currency(invoice.total)}`,
        ...(Number(invoice.amount_paid) > 0 ? [`Paid so far: ${currency(invoice.amount_paid)}`] : []),
        `Balance due: ${currency(balance)}${balance > 0 ? ` by ${format(due, "MMMM d, yyyy")}` : ""}`,
        "",
        "If you have any questions, just reply to this email.",
        "",
        signOff,
      ].join("\n")
      try {
        const pdf = await renderInvoicePdf({ ...invoice, sent_at: invoice.sent_at ?? new Date().toISOString() }, company)
        await sendEmail({
          to: recipient,
          subject: `Invoice ${invoice.invoice_number} from ${company.companyName}`,
          text,
          attachments: [{ filename: `${invoice.invoice_number}.pdf`, content: pdf, contentType: "application/pdf" }],
        })
      } catch (e) {
        const msg = smtpErrorMessage(e)
        await record("FAILED", recipient, msg)
        await logAudit(user, { action: "invoice.send_failed", entityType: "invoice", entityId: id, details: { channel, to: recipient, error: msg } })
        return Response.json({ error: msg }, { status: e instanceof HttpError ? e.status : 502 })
      }
    } else {
      recipient = str(b.note, "Note", { max: 200 })
    }

    await record("SENT", recipient, null)
    await queryPg(
      `UPDATE invoices SET status = CASE WHEN status = 'DRAFT' THEN 'SENT' ELSE status END,
              sent_at = COALESCE(sent_at, now()), sent_via = $3, updated_at = now()
        WHERE invoice_id = $1 AND tenant_id = $2`,
      [id, user.tenantId, channel],
    )
    await logAudit(user, { action: "invoice.send", entityType: "invoice", entityId: id, details: { invoiceNumber: invoice.invoice_number, channel, to: recipient } })
    return Response.json({ ok: true, channel, recipient })
  } catch (e) {
    return handleRouteError(e, "POST /api/invoices/[id]/send", "Failed to send invoice")
  }
}
