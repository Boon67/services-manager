/**
 * Renders an invoice to PDF (pdfkit, built-in Helvetica — no font files to
 * ship). Mirrors the printable /invoices/[id] page: company header, bill-to,
 * lines, totals, payments, balance due and the footer from Settings.
 */

import PDFDocument from "pdfkit"
import { addDays, format } from "date-fns"
import type { Company } from "@/lib/tenant"
import type { InvoiceDetail } from "@/lib/invoice-data"
import { parseDay } from "@/lib/dates"

const currency = (n: number | string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n))

export function companyAddressLines(c: Company): string[] {
  const cityLine = [c.city, [c.state, c.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ")
  return [c.addressLine1, c.addressLine2, cityLine].filter((s): s is string => !!s)
}

export function invoiceDates(inv: Pick<InvoiceDetail, "created_at" | "sent_at">, company: Company) {
  const issued = new Date(inv.sent_at ?? inv.created_at)
  return { issued, due: addDays(issued, company.paymentTermsDays) }
}

export function renderInvoicePdf(inv: InvoiceDetail, company: Company): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margin: 54, info: { Title: `Invoice ${inv.invoice_number}`, Author: company.companyName } })
    const chunks: Buffer[] = []
    doc.on("data", (c: Buffer) => chunks.push(c))
    doc.on("end", () => resolve(Buffer.concat(chunks)))
    doc.on("error", reject)

    const left = doc.page.margins.left
    const right = doc.page.width - doc.page.margins.right
    const width = right - left
    const { issued, due } = invoiceDates(inv, company)
    const balance = Number(inv.total) - Number(inv.amount_paid)

    // Header: company on the left, invoice meta on the right.
    const top = doc.y
    doc.font("Helvetica-Bold").fontSize(16).text(company.legalName || company.companyName, left, top, { width: width / 2 })
    doc.font("Helvetica").fontSize(9).fillColor("#444")
    for (const line of [...companyAddressLines(company), company.phone, company.email].filter(Boolean) as string[]) doc.text(line, { width: width / 2 })
    const leftBottom = doc.y

    doc.fillColor("#000").font("Helvetica-Bold").fontSize(20).text("INVOICE", left, top, { width, align: "right" })
    doc.font("Helvetica").fontSize(9)
    const meta = [
      `Invoice # ${inv.invoice_number}`,
      `Issued ${format(issued, "MMM d, yyyy")}`,
      `Due ${format(due, "MMM d, yyyy")}`,
      ...(inv.work_order_number ? [`Work order ${inv.work_order_number}`] : []),
    ]
    for (const m of meta) doc.text(m, { width, align: "right" })
    if (inv.status === "VOID" || inv.status === "PAID") {
      doc.font("Helvetica-Bold").fontSize(12).fillColor(inv.status === "VOID" ? "#b91c1c" : "#047857")
      doc.text(inv.status, { width, align: "right" })
      doc.fillColor("#000")
    }
    doc.y = Math.max(leftBottom, doc.y) + 18

    // Bill to / service address.
    const blockTop = doc.y
    doc.font("Helvetica-Bold").fontSize(8).fillColor("#666").text("BILL TO", left, blockTop)
    doc.font("Helvetica").fontSize(10).fillColor("#000").text(inv.customer_name)
    for (const l of [inv.customer_phone, inv.customer_email].filter(Boolean) as string[]) doc.fontSize(9).text(l)
    const billBottom = doc.y
    doc.font("Helvetica-Bold").fontSize(8).fillColor("#666").text("SERVICE ADDRESS", left + width / 2, blockTop)
    doc.font("Helvetica").fontSize(10).fillColor("#000").text(inv.service_address, left + width / 2, doc.y, { width: width / 2 })
    doc.fontSize(9).fillColor("#444").text(inv.job_type, left + width / 2, doc.y, { width: width / 2 })
    doc.y = Math.max(billBottom, doc.y) + 18

    // Line items.
    const cols = { desc: left, qty: left + width * 0.6, price: left + width * 0.72, total: left + width * 0.86 }
    const colW = width * 0.14
    const header = doc.y
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#000")
    doc.text("Description", cols.desc, header, { width: width * 0.58 })
    doc.text("Qty", cols.qty, header, { width: width * 0.1, align: "right" })
    doc.text("Unit price", cols.price, header, { width: colW, align: "right" })
    doc.text("Amount", cols.total, header, { width: colW, align: "right" })
    doc.moveTo(left, doc.y + 3).lineTo(right, doc.y + 3).strokeColor("#999").stroke()
    doc.y += 8
    doc.font("Helvetica")
    const anyNonTaxable = inv.lines.some((l) => !l.taxable)
    for (const l of inv.lines) {
      if (doc.y > doc.page.height - 160) doc.addPage()
      const rowTop = doc.y
      doc.text(anyNonTaxable && !l.taxable ? `${l.description} (not taxed)` : l.description, cols.desc, rowTop, { width: width * 0.58 })
      const rowBottom = doc.y
      doc.text(String(Number(l.quantity)), cols.qty, rowTop, { width: width * 0.1, align: "right" })
      doc.text(currency(l.unit_price), cols.price, rowTop, { width: colW, align: "right" })
      doc.text(currency(l.line_total), cols.total, rowTop, { width: colW, align: "right" })
      doc.y = rowBottom + 4
    }
    doc.moveTo(left, doc.y).lineTo(right, doc.y).strokeColor("#ddd").stroke()
    doc.y += 8

    // Totals.
    const totalRow = (label: string, value: string, bold = false) => {
      const y = doc.y
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 11 : 9)
      doc.text(label, cols.price - width * 0.15, y, { width: width * 0.29, align: "right" })
      doc.text(value, cols.total, y, { width: colW, align: "right" })
      doc.moveDown(0.3)
    }
    totalRow("Subtotal", currency(inv.subtotal))
    totalRow(company.taxRatePct > 0 ? `Tax (${company.taxRatePct}%)` : "Tax", currency(inv.tax_amount))
    totalRow("Total", currency(inv.total), true)
    for (const p of inv.payments) {
      totalRow(`Paid ${format(parseDay(p.received_on), "MMM d")} (${p.payment_method.toLowerCase()}${p.reference ? ` ${p.reference}` : ""})`, `-${currency(p.amount)}`)
    }
    totalRow("Balance due", currency(Math.max(0, balance)), true)

    doc.moveDown(2)
    doc.font("Helvetica").fontSize(9).fillColor("#444")
    doc.text(`Payment due within ${company.paymentTermsDays} days of the issue date.`, left, doc.y, { width })
    if (company.invoiceFooter) doc.moveDown(0.5).text(company.invoiceFooter, { width })
    doc.end()
  })
}
