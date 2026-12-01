"use client"

import { use } from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import { addDays, format } from "date-fns"
import { Button } from "@/components/ui/button"
import { formatAddress, useCompany } from "@/components/company"

export const dynamic = "force-dynamic"

interface InvoiceDetail {
  invoice_id: string
  invoice_number: string
  status: string
  subtotal: string
  tax_amount: string
  total: string
  amount_paid: string
  created_at: string
  work_order_number: string | null
  job_type: string
  job_description: string | null
  customer_name: string
  customer_email: string | null
  customer_phone: string | null
  service_address: string
  lines: { description: string; quantity: string; unit_price: string; line_total: string }[]
  payments: { amount: string; payment_method: string; reference: string | null; received_on: string }[]
}

const currency = (n: number | string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n))

/** Printable invoice (browser Print → Save as PDF). Header and nav are hidden when printing. */
export default function InvoicePrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { data: company } = useCompany()
  const { data: inv, error } = useQuery<InvoiceDetail>({
    queryKey: ["invoice", id],
    queryFn: async () => {
      const res = await fetch(`/api/invoices/${id}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "Failed to load invoice")
      return data
    },
  })

  if (error) return <main className="p-6"><p className="text-sm text-destructive">{(error as Error).message}</p></main>
  if (!inv || !company) return <main className="p-6 text-sm text-muted-foreground">Loading…</main>

  const issued = new Date(inv.created_at)
  const due = addDays(issued, company.paymentTermsDays)
  const balance = Number(inv.total) - Number(inv.amount_paid)
  const taxLabel = company.taxRatePct > 0 ? `Tax (${company.taxRatePct}%)` : "Tax"

  return (
    <main className="p-6 max-w-3xl mx-auto print:p-0 print:max-w-none">
      <div className="flex gap-2 mb-6 print:hidden">
        <Button variant="outline" size="sm" asChild><Link href="/invoices">← Invoices</Link></Button>
        <Button size="sm" onClick={() => window.print()}>Print / Save PDF</Button>
      </div>

      <article className="bg-background text-foreground space-y-8 print:text-black">
        <header className="flex justify-between gap-6">
          <div>
            <h1 className="text-2xl font-semibold">{company.legalName || company.companyName}</h1>
            <p className="text-sm whitespace-pre-line">{formatAddress(company)}</p>
            <p className="text-sm">{[company.phone, company.email].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="text-right">
            <p className="text-xl font-semibold tracking-wide">INVOICE</p>
            <p className="font-mono">{inv.invoice_number}</p>
            <p className="text-sm">Issued {format(issued, "MMM d, yyyy")}</p>
            <p className="text-sm">{company.paymentTermsDays === 0 ? "Due on receipt" : `Due ${format(due, "MMM d, yyyy")}`}</p>
            {inv.status === "PAID" && <p className="text-sm font-semibold text-emerald-700">PAID</p>}
            {inv.status === "VOID" && <p className="text-sm font-semibold text-red-700">VOID</p>}
          </div>
        </header>

        <section className="grid grid-cols-2 gap-6 text-sm">
          <div>
            <p className="text-xs uppercase text-muted-foreground">Bill to</p>
            <p className="font-medium">{inv.customer_name}</p>
            {inv.customer_phone && <p>{inv.customer_phone}</p>}
            {inv.customer_email && <p>{inv.customer_email}</p>}
          </div>
          <div>
            <p className="text-xs uppercase text-muted-foreground">Service address</p>
            <p>{inv.service_address}</p>
            <p className="mt-1">{inv.job_type}{inv.work_order_number ? ` · Work order ${inv.work_order_number}` : ""}</p>
          </div>
        </section>

        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-2">Description</th>
              <th className="py-2 text-right">Qty</th>
              <th className="py-2 text-right">Unit price</th>
              <th className="py-2 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {inv.lines.map((l, i) => (
              <tr key={i} className="border-b">
                <td className="py-2">{l.description}</td>
                <td className="py-2 text-right">{Number(l.quantity)}</td>
                <td className="py-2 text-right">{currency(l.unit_price)}</td>
                <td className="py-2 text-right">{currency(l.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <section className="ml-auto w-64 text-sm space-y-1">
          <div className="flex justify-between"><span>Subtotal</span><span>{currency(inv.subtotal)}</span></div>
          <div className="flex justify-between"><span>{taxLabel}</span><span>{currency(inv.tax_amount)}</span></div>
          <div className="flex justify-between font-semibold border-t pt-1"><span>Total</span><span>{currency(inv.total)}</span></div>
          {inv.payments.map((p, i) => (
            <div key={i} className="flex justify-between text-muted-foreground">
              <span>Paid {format(new Date(p.received_on), "MMM d")} ({p.payment_method.toLowerCase()}{p.reference ? ` #${p.reference}` : ""})</span>
              <span>−{currency(p.amount)}</span>
            </div>
          ))}
          <div className="flex justify-between font-semibold border-t pt-1"><span>Balance due</span><span>{currency(Math.max(balance, 0))}</span></div>
        </section>

        {company.invoiceFooter && <footer className="text-sm whitespace-pre-line border-t pt-4">{company.invoiceFooter}</footer>}
      </article>
    </main>
  )
}
