"use client"

import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Alert, AlertDescription } from "@/components/ui/alert"
import Link from "next/link"
import { useCompany } from "@/components/company"
import { HelpLink } from "@/components/help-link"
import { SearchSelect } from "@/components/search-select"
import { FilterSelect, SortableHead, TableToolbar, noMatchText, useTableControls } from "@/components/data-table"
import { formatDay } from "@/lib/dates"

export const dynamic = "force-dynamic"

interface Job {
  job_id: string
  job_type: string
  customer_name: string
  status: string
}
interface PriceBookItem {
  price_book_item_id: string
  name: string
  unit_price: string
  item_type: string
  taxable: boolean
}
interface WorkOrderLine {
  description: string
  quantity: string
  line_total: string
}
interface WorkOrder {
  work_order_id: string
  work_order_number: string
  status: string
  subtotal: string
  tax_amount: string
  total: string
  job_id: string
  approved_by_name: string | null
  line_items: WorkOrderLine[]
}
interface Invoice {
  invoice_id: string
  invoice_number: string
  status: string
  subtotal: string
  tax_amount: string
  total: string
  balance_due: string
  customer_name: string
  job_type: string
  work_order_number: string | null
  created_at: string
  sent_at: string | null
  sent_via: string | null
  auto_created: boolean
  customer_email: string | null
}
interface LineDraft {
  priceBookItemId: string
  description: string
  quantity: number
  unitPrice: number
  /** Preview only; the server re-reads taxability from the price book. */
  taxable: boolean
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
  return data
}

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
  return data
}

const currency = (n: number | string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n))

const invoiceStatusColor: Record<string, string> = {
  DRAFT: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  SENT: "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200",
  PARTIALLY_PAID: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  PAID: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  VOID: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
}

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background"

/** Invoice a job that has an approved work order: the signed lines become the bill. */
function FromWorkOrder({ workOrder, onCreate, pending }: { workOrder: WorkOrder; onCreate: () => void; pending: boolean }) {
  return (
    <div className="space-y-3">
      <p className="text-sm">
        Approved work order <span className="font-mono">{workOrder.work_order_number}</span>
        {workOrder.approved_by_name && <> signed by {workOrder.approved_by_name}</>}. The invoice will match it exactly.
      </p>
      <div className="border rounded-md p-3 text-sm space-y-1">
        {workOrder.line_items.map((l, i) => (
          <div key={i} className="flex justify-between">
            <span>
              {Number(l.quantity)} × {l.description}
            </span>
            <span>{currency(l.line_total)}</span>
          </div>
        ))}
        <div className="flex justify-between pt-1 border-t">
          <span>Tax</span>
          <span>{currency(workOrder.tax_amount)}</span>
        </div>
        <div className="flex justify-between font-medium">
          <span>Total</span>
          <span>{currency(workOrder.total)}</span>
        </div>
      </div>
      <Button onClick={onCreate} disabled={pending}>
        {pending ? "Creating…" : `Draft invoice from ${workOrder.work_order_number}`}
      </Button>
    </div>
  )
}

/** Manual builder for jobs that never needed a work order. */
function ManualLines({ priceBook, onCreate, pending }: { priceBook: PriceBookItem[]; onCreate: (lines: LineDraft[]) => void; pending: boolean }) {
  const [lines, setLines] = useState<LineDraft[]>([])
  const [selectedItem, setSelectedItem] = useState("")
  const [quantity, setQuantity] = useState(1)

  const addLine = () => {
    const item = priceBook.find((p) => p.price_book_item_id === selectedItem)
    if (!item || !(quantity > 0)) return
    setLines((prev) => [...prev, { priceBookItemId: item.price_book_item_id, description: item.name, quantity, unitPrice: Number(item.unit_price), taxable: item.taxable }])
  }

  const { data: company } = useCompany()
  const taxRatePct = company?.taxRatePct ?? 0
  const subtotal = lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0)
  const taxableSubtotal = lines.reduce((sum, l) => (l.taxable ? sum + l.quantity * l.unitPrice : sum), 0)
  const tax = Math.round(taxableSubtotal * taxRatePct) / 100

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">No work order on this job — add the billable items directly.</p>
      <div className="flex flex-wrap items-end gap-2">
        <SearchSelect
          className="min-w-72 flex-1"
          ariaLabel="Price book item"
          placeholder="Type to find a part or service…"
          value={selectedItem}
          onChange={setSelectedItem}
          options={priceBook.map((p) => ({ value: p.price_book_item_id, label: p.name, hint: `${currency(p.unit_price)} · ${p.item_type.toLowerCase()}` }))}
        />
        <input
          type="number"
          min={1}
          step="any"
          className={`${inputClass} w-20`}
          value={quantity}
          onChange={(e) => setQuantity(Number(e.target.value))}
        />
        <Button size="sm" variant="outline" onClick={addLine} disabled={!selectedItem || !(quantity > 0)}>
          Add line
        </Button>
      </div>

      {lines.length > 0 && (
        <div className="border rounded-md p-3 text-sm space-y-1">
          {lines.map((l, i) => (
            <div key={i} className="flex justify-between items-center gap-2">
              <span>
                {l.quantity} × {l.description}
              </span>
              <span className="flex items-center gap-2">
                {currency(l.quantity * l.unitPrice)}
                <button
                  type="button"
                  className="text-muted-foreground hover:text-destructive"
                  aria-label="Remove line"
                  onClick={() => setLines((prev) => prev.filter((_, j) => j !== i))}
                >
                  ✕
                </button>
              </span>
            </div>
          ))}
          <div className="flex justify-between pt-1 border-t">
            <span>Subtotal</span>
            <span>{currency(subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>Tax ({taxRatePct}%)</span>
            <span>{currency(tax)}</span>
          </div>
          <div className="flex justify-between font-medium">
            <span>Total</span>
            <span>{currency(subtotal + tax)}</span>
          </div>
        </div>
      )}

      <Button onClick={() => onCreate(lines)} disabled={lines.length === 0 || pending}>
        {pending ? "Creating…" : "Create draft invoice"}
      </Button>
    </div>
  )
}

function CreateInvoiceCard({
  completedJobs,
  workOrders,
  priceBook,
  initialJobId,
  onCreated,
}: {
  completedJobs: Job[]
  workOrders: WorkOrder[]
  priceBook: PriceBookItem[]
  initialJobId: string
  onCreated: (invoiceNumber: string) => void
}) {
  const [jobId, setJobId] = useState(initialJobId)
  useEffect(() => setJobId(initialJobId), [initialJobId])

  const create = useMutation({
    mutationFn: (lineItems?: LineDraft[]) => postJson("/api/invoices", { jobId, lineItems }),
    onSuccess: (r: { invoiceNumber: string }) => {
      setJobId("")
      onCreated(r.invoiceNumber)
    },
  })

  if (completedJobs.length === 0) {
    return (
      <Alert>
        <AlertDescription>No completed jobs are waiting for an invoice right now. Jobs with a signed work order are drafted automatically and appear under Ready to send.</AlertDescription>
      </Alert>
    )
  }

  // Newest work order per job, matching the server's approval gate.
  const workOrder = workOrders.find((w) => w.job_id === jobId)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Build an invoice</CardTitle>
        <CardDescription>Completed jobs with a signed work order are drafted automatically. Pick any other completed job to bill it here.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">

        <SearchSelect
          ariaLabel="Completed job"
          placeholder="Type a customer or job type…"
          value={jobId}
          onChange={setJobId}
          options={completedJobs.map((j) => {
            const wo = workOrders.find((w) => w.job_id === j.job_id)
            return {
              value: j.job_id,
              label: `${j.customer_name} — ${j.job_type}`,
              hint: wo ? `${wo.work_order_number}: ${wo.status.toLowerCase()}` : "No work order — enter lines",
            }
          })}
        />
        {jobId &&
          (workOrder?.status === "APPROVED" ? (
            <FromWorkOrder workOrder={workOrder} onCreate={() => create.mutate(undefined)} pending={create.isPending} />
          ) : workOrder ? (
            <Alert>
              <AlertDescription>
                {workOrder.work_order_number} is {workOrder.status.toLowerCase()}. The customer must approve it on the
                technician&apos;s phone before this job can be invoiced.
              </AlertDescription>
            </Alert>
          ) : (
            <ManualLines key={jobId} priceBook={priceBook} onCreate={(lines) => create.mutate(lines)} pending={create.isPending} />
          ))}

        {create.error && <p className="text-sm text-destructive">{(create.error as Error).message}</p>}
      </CardContent>
    </Card>
  )
}

const PAYMENT_METHODS: { value: string; label: string; refLabel: string }[] = [
  { value: "CASH", label: "Cash", refLabel: "Receipt # (optional)" },
  { value: "CHECK", label: "Check", refLabel: "Check number" },
  { value: "CARD", label: "Card (terminal)", refLabel: "Terminal approval / receipt #" },
  { value: "ACH", label: "ACH / bank transfer", refLabel: "Transfer reference" },
  { value: "OTHER", label: "Other", refLabel: "Reference" },
]

const today = () => new Date().toLocaleDateString("en-CA") // YYYY-MM-DD in local time

/** Record a payment taken outside the app (cash, check, card terminal, ACH). */
function PaymentForm({ invoice, onDone, onCancel }: { invoice: Invoice; onDone: () => void; onCancel: () => void }) {
  const [amount, setAmount] = useState(Number(invoice.balance_due).toFixed(2))
  const [method, setMethod] = useState("CHECK")
  const [reference, setReference] = useState("")
  const [receivedOn, setReceivedOn] = useState(today())
  const [note, setNote] = useState("")
  const m = PAYMENT_METHODS.find((x) => x.value === method)!

  const pay = useMutation({
    mutationFn: () =>
      postJson("/api/payments", { invoiceId: invoice.invoice_id, amount: Number(amount), paymentMethod: method, reference, receivedOn, note }),
    onSuccess: onDone,
  })

  return (
    <div className="flex flex-col gap-2 min-w-72">
      <div className="flex gap-2">
        <input type="number" min={0.01} step="0.01" max={Number(invoice.balance_due)} aria-label="Amount"
          className={`${inputClass} w-28`} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <select className={inputClass} aria-label="Method" value={method} onChange={(e) => setMethod(e.target.value)}>
          {PAYMENT_METHODS.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
        </select>
      </div>
      <input className={inputClass} placeholder={m.refLabel} aria-label="Reference" value={reference} onChange={(e) => setReference(e.target.value)} />
      <div className="flex gap-2">
        <input type="date" className={inputClass} aria-label="Received on" value={receivedOn} max={today()} onChange={(e) => setReceivedOn(e.target.value)} />
        <input className={`${inputClass} flex-1`} placeholder="Note (optional)" aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => pay.mutate()}
          disabled={pay.isPending || !(Number(amount) > 0) || (method === "CHECK" && !reference.trim())}>
          {pay.isPending ? "Recording…" : "Record payment"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
      {pay.error && <p className="text-xs text-destructive">{(pay.error as Error).message}</p>}
    </div>
  )
}

interface PaymentRow {
  payment_id: string
  amount: string
  payment_method: string
  reference: string | null
  note: string | null
  received_on: string
  recorded_by_name: string | null
  voided_at: string | null
  void_reason: string | null
  voided_by_name: string | null
}

/** Payment history for one invoice, with void for entries made in error. */
function PaymentHistory({ invoiceId, onChange }: { invoiceId: string; onChange: () => void }) {
  const qc = useQueryClient()
  const { data, error } = useQuery({
    queryKey: ["payments", invoiceId],
    queryFn: () => fetchJson<PaymentRow[]>(`/api/payments?invoiceId=${invoiceId}`),
  })
  const voidPayment = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => postJson(`/api/payments/${id}/void`, { reason }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["payments", invoiceId] })
      onChange()
    },
  })

  if (error) return <p className="text-xs text-destructive">{(error as Error).message}</p>
  if (!data) return <p className="text-xs text-muted-foreground">Loading payments…</p>
  if (data.length === 0) return <p className="text-xs text-muted-foreground">No payments recorded.</p>
  return (
    <div className="text-xs space-y-1">
      {data.map((p) => (
        <div key={p.payment_id} className={`flex items-center gap-2 ${p.voided_at ? "line-through opacity-60" : ""}`}>
          <span className="font-medium">{currency(p.amount)}</span>
          <span>{p.payment_method.toLowerCase()}{p.reference ? ` #${p.reference}` : ""}</span>
          <span className="text-muted-foreground">{formatDay(p.received_on)} · {p.recorded_by_name ?? "—"}</span>
          {p.voided_at ? (
            <span className="no-underline text-destructive" title={p.void_reason ?? ""}>voided by {p.voided_by_name}: {p.void_reason}</span>
          ) : (
            <button type="button" className="text-destructive hover:underline ml-auto" disabled={voidPayment.isPending}
              onClick={() => {
                const reason = window.prompt("Why are you voiding this payment? (e.g. bounced check, entered twice)")
                if (reason?.trim()) voidPayment.mutate({ id: p.payment_id, reason: reason.trim() })
              }}>
              Void
            </button>
          )}
        </div>
      ))}
      {voidPayment.error && <p className="text-destructive">{(voidPayment.error as Error).message}</p>}
    </div>
  )
}

/** Email the invoice PDF to the customer, or record that it was delivered another way. */
function SendInvoice({ invoice, emailReady, onDone, compact }: { invoice: Invoice; emailReady: boolean; onDone: (msg: string) => void; compact?: boolean }) {
  const [to, setTo] = useState(invoice.customer_email ?? "")
  const [open, setOpen] = useState(!compact)
  const send = useMutation({
    mutationFn: (body: Record<string, unknown>) => postJson(`/api/invoices/${invoice.invoice_id}/send`, body),
    onSuccess: (r: { channel: string; recipient: string | null }) =>
      onDone(r.channel === "EMAIL" ? `${invoice.invoice_number} emailed to ${r.recipient}.` : `${invoice.invoice_number} marked as sent.`),
  })
  if (!open) {
    return (
      <button type="button" className="text-muted-foreground hover:underline" onClick={() => setOpen(true)}>
        Email again
      </button>
    )
  }
  return (
    <div className="flex flex-col gap-1.5 min-w-72">
      <div className="flex gap-2">
        <input type="email" className={`${inputClass} flex-1`} aria-label="Send to" placeholder="customer@example.com"
          value={to} onChange={(e) => setTo(e.target.value)} disabled={!emailReady} />
        <Button size="sm" disabled={send.isPending || !emailReady || !to.trim()} onClick={() => send.mutate({ channel: "EMAIL", to: to.trim() })}>
          {send.isPending ? "Sending…" : "Email PDF"}
        </Button>
      </div>
      <div className="flex gap-3 text-xs items-center">
        {invoice.status === "DRAFT" && (
          <button type="button" className="text-muted-foreground hover:underline" disabled={send.isPending}
            onClick={() => {
              const note = window.prompt("How was it delivered? (e.g. handed to customer, mailed)", "Handed to customer")
              if (note !== null) send.mutate({ channel: "MANUAL", note })
            }}>
            Mark sent without email
          </button>
        )}
        {compact && <button type="button" className="text-muted-foreground hover:underline" onClick={() => setOpen(false)}>Cancel</button>}
        {!emailReady && <span className="text-amber-700 dark:text-amber-400">Email isn&apos;t set up — the owner can turn it on in Settings.</span>}
      </div>
      {send.error && <p className="text-xs text-destructive">{(send.error as Error).message}</p>}
    </div>
  )
}

/** Drafts waiting to go to the customer — auto-created when a signed job is completed. */
function ReadyToSend({ drafts, emailReady, onSent }: { drafts: Invoice[]; emailReady: boolean; onSent: (msg: string) => void }) {
  if (drafts.length === 0) return null
  return (
    <Card className="border-blue-300 dark:border-blue-900">
      <CardHeader>
        <CardTitle>Ready to send ({drafts.length})</CardTitle>
        <CardDescription>Check each draft, then email it to the customer with the PDF attached.</CardDescription>
      </CardHeader>
      <CardContent className="divide-y">
        {drafts.map((inv) => (
          <div key={inv.invoice_id} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-start justify-between gap-4">
            <div className="text-sm">
              <div>
                <Link href={`/invoices/${inv.invoice_id}`} className="font-mono hover:underline">{inv.invoice_number}</Link>
                <span className="font-medium"> · {inv.customer_name}</span> · {currency(inv.total)}
              </div>
              <div className="text-xs text-muted-foreground">
                {inv.job_type}{inv.work_order_number ? ` · from ${inv.work_order_number}` : ""}
                {inv.auto_created ? " · drafted automatically when the job was completed" : ""}
              </div>
              <div className="flex gap-3 text-xs mt-1">
                <Link href={`/invoices/${inv.invoice_id}`} className="text-muted-foreground hover:underline">Review</Link>
                <a href={`/api/invoices/${inv.invoice_id}/pdf`} target="_blank" rel="noopener" className="text-muted-foreground hover:underline">PDF</a>
              </div>
            </div>
            <SendInvoice invoice={inv} emailReady={emailReady} onDone={onSent} />
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

export default function InvoicesPage() {
  const queryClient = useQueryClient()
  const [initialJobId, setInitialJobId] = useState("")
  const [payingId, setPayingId] = useState<string | null>(null)
  const [historyId, setHistoryId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState("")

  // Deep link from the Work Orders page: /invoices?jobId=...
  useEffect(() => {
    setInitialJobId(new URLSearchParams(window.location.search).get("jobId") ?? "")
  }, [])

  const jobsQuery = useQuery({ queryKey: ["jobs"], queryFn: () => fetchJson<Job[]>("/api/jobs") })
  const priceBookQuery = useQuery({ queryKey: ["pricebook"], queryFn: () => fetchJson<PriceBookItem[]>("/api/pricebook") })
  const workOrdersQuery = useQuery({ queryKey: ["work-orders"], queryFn: () => fetchJson<WorkOrder[]>("/api/work-orders") })
  const invoicesQuery = useQuery({ queryKey: ["invoices"], queryFn: () => fetchJson<Invoice[]>("/api/invoices"), refetchInterval: 60_000 })
  const emailStatus = useQuery({ queryKey: ["email-status"], queryFn: () => fetchJson<{ ready: boolean }>("/api/settings/email/status") })
  const emailReady = emailStatus.data?.ready ?? false
  // Keyed on sent_at, not status: a draft paid on site is PAID but still needs sending.
  const drafts = (invoicesQuery.data ?? []).filter((i) => !i.sent_at && i.status !== "VOID")
  const table = useTableControls(invoicesQuery.data, {
    filter: (i) =>
      !statusFilter ||
      (statusFilter === "UNSENT"
        ? !i.sent_at && i.status !== "VOID"
        : statusFilter === "OPEN"
          ? ["DRAFT", "SENT", "PARTIALLY_PAID"].includes(i.status)
          : i.status === statusFilter),
    search: (i) => [i.invoice_number, i.customer_name, i.job_type, i.work_order_number, i.customer_email, i.status],
    sorters: {
      number: (i) => i.invoice_number,
      customer: (i) => i.customer_name,
      job: (i) => i.job_type,
      status: (i) => i.status,
      total: (i) => Number(i.total),
      balance: (i) => (i.status === "PAID" ? 0 : Number(i.balance_due)),
      date: (i) => i.created_at,
    },
    initialSort: { key: "date", dir: "desc" },
  })

  const completedJobs = (jobsQuery.data ?? []).filter((j) => j.status === "COMPLETED")
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["invoices"] })
    queryClient.invalidateQueries({ queryKey: ["dashboard"] })
  }

  return (
    <main className="p-4 max-w-5xl mx-auto space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Invoices</h1>
          <p className="text-sm text-muted-foreground">
            Review drafts, email invoices to customers and record payments. No card details are stored here.
          </p>
        </div>
        <HelpLink slug="invoices-payments" />
      </div>

      {invoicesQuery.error && <p className="text-sm text-destructive">{(invoicesQuery.error as Error).message}</p>}

      {notice && (
        <Alert>
          <AlertDescription className="flex justify-between gap-4">
            <span>{notice}</span>
            <button type="button" className="text-muted-foreground hover:underline" onClick={() => setNotice(null)}>Dismiss</button>
          </AlertDescription>
        </Alert>
      )}

      <ReadyToSend drafts={drafts} emailReady={emailReady} onSent={(msg) => { setNotice(msg); refresh() }} />

      <CreateInvoiceCard
        completedJobs={completedJobs}
        workOrders={workOrdersQuery.data ?? []}
        priceBook={priceBookQuery.data ?? []}
        initialJobId={initialJobId}
        onCreated={(num: string) => {
          setNotice(`Draft ${num} created. Review it and send it from Ready to send.`)
          refresh()
          queryClient.invalidateQueries({ queryKey: ["jobs"] })
        }}
      />

      <Card>
        <CardHeader>
          <CardTitle>All invoices</CardTitle>
        </CardHeader>
        <CardContent>
          <TableToolbar search={table.search} onSearch={table.setSearch} placeholder="Search invoice #, customer, job…" shown={table.rows.length} total={table.total}>
            <FilterSelect label="Status" value={statusFilter} onChange={setStatusFilter} options={[
              { value: "UNSENT", label: "Not sent yet" },
              { value: "OPEN", label: "Balance due" },
              { value: "SENT", label: "Sent" },
              { value: "PARTIALLY_PAID", label: "Partially paid" },
              { value: "PAID", label: "Paid" },
              { value: "VOID", label: "Void" },
            ]} />
          </TableToolbar>
          <Table>
            <TableHeader>
              <TableRow>
                <SortableHead label="Invoice #" sortKey="number" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Customer" sortKey="customer" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Job" sortKey="job" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Status" sortKey="status" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Total" sortKey="total" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Balance due" sortKey="balance" sort={table.sort} onSort={table.toggleSort} />
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.rows.map((inv) => {
                const payable = inv.status === "DRAFT" || inv.status === "SENT" || inv.status === "PARTIALLY_PAID"
                const hasPayments = inv.status === "PARTIALLY_PAID" || inv.status === "PAID" || Number(inv.balance_due) < Number(inv.total)
                return (
                  <TableRow key={inv.invoice_id}>
                    <TableCell className="font-mono text-sm">
                      <Link href={`/invoices/${inv.invoice_id}`} className="hover:underline">{inv.invoice_number}</Link>
                      {inv.work_order_number && <div className="text-xs text-muted-foreground">from {inv.work_order_number}</div>}
                    </TableCell>
                    <TableCell>{inv.customer_name}</TableCell>
                    <TableCell>{inv.job_type}</TableCell>
                    <TableCell>
                      <Badge className={invoiceStatusColor[inv.status] ?? ""}>{inv.status === "DRAFT" ? "DRAFT · not sent" : inv.status}</Badge>
                      {!inv.sent_at && inv.status !== "DRAFT" && inv.status !== "VOID" && (
                        <div className="text-xs text-muted-foreground mt-1">Not sent yet</div>
                      )}
                      {inv.sent_at && (
                        <div className="text-xs text-muted-foreground mt-1">
                          {inv.sent_via === "EMAIL" ? "Emailed" : "Sent"} {new Date(inv.sent_at).toLocaleDateString()}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="font-medium">{currency(inv.total)}</TableCell>
                    <TableCell>{payable ? currency(inv.balance_due) : "—"}</TableCell>
                    <TableCell className="space-y-2">
                      {payable &&
                        (payingId === inv.invoice_id ? (
                          <PaymentForm
                            invoice={inv}
                            onCancel={() => setPayingId(null)}
                            onDone={() => {
                              setPayingId(null)
                              queryClient.invalidateQueries({ queryKey: ["payments", inv.invoice_id] })
                              refresh()
                            }}
                          />
                        ) : (
                          <Button size="sm" variant="outline" onClick={() => setPayingId(inv.invoice_id)}>
                            Record payment
                          </Button>
                        ))}
                      <div className="flex gap-3 text-xs">
                        <Link href={`/invoices/${inv.invoice_id}`} className="text-muted-foreground hover:underline">View / print</Link>
                        <a href={`/api/invoices/${inv.invoice_id}/pdf`} target="_blank" rel="noopener" className="text-muted-foreground hover:underline">PDF</a>
                        {inv.sent_at && inv.status !== "VOID" && emailReady && (
                          <SendInvoice compact invoice={inv} emailReady={emailReady} onDone={(msg) => { setNotice(msg); refresh() }} />
                        )}
                        {hasPayments && (
                          <button type="button" className="text-muted-foreground hover:underline"
                            onClick={() => setHistoryId(historyId === inv.invoice_id ? null : inv.invoice_id)}>
                            {historyId === inv.invoice_id ? "Hide payments" : "Payments"}
                          </button>
                        )}
                      </div>
                      {historyId === inv.invoice_id && <PaymentHistory invoiceId={inv.invoice_id} onChange={refresh} />}
                    </TableCell>
                  </TableRow>
                )
              })}
              {!invoicesQuery.isLoading && table.rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                    {noMatchText(table.total, "No invoices yet.")}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  )
}
