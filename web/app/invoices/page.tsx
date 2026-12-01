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
}
interface LineDraft {
  priceBookItemId: string
  description: string
  quantity: number
  unitPrice: number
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
        {pending ? "Creating…" : `Invoice from ${workOrder.work_order_number}`}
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
    setLines((prev) => [...prev, { priceBookItemId: item.price_book_item_id, description: item.name, quantity, unitPrice: Number(item.unit_price) }])
  }

  const { data: company } = useCompany()
  const taxRatePct = company?.taxRatePct ?? 0
  const subtotal = lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0)
  const tax = Math.round(subtotal * taxRatePct) / 100

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">No work order on this job — add the billable items directly.</p>
      <div className="flex flex-wrap items-end gap-2">
        <select className={inputClass} value={selectedItem} onChange={(e) => setSelectedItem(e.target.value)}>
          <option value="">Choose price book item…</option>
          {priceBook.map((p) => (
            <option key={p.price_book_item_id} value={p.price_book_item_id}>
              {p.name} ({currency(p.unit_price)})
            </option>
          ))}
        </select>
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
        {pending ? "Creating…" : "Create & send invoice"}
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
  onCreated: () => void
}) {
  const [jobId, setJobId] = useState(initialJobId)
  useEffect(() => setJobId(initialJobId), [initialJobId])

  const create = useMutation({
    mutationFn: (lineItems?: LineDraft[]) => postJson("/api/invoices", { jobId, lineItems }),
    onSuccess: () => {
      setJobId("")
      onCreated()
    },
  })

  if (completedJobs.length === 0) {
    return (
      <Alert>
        <AlertDescription>No completed jobs are waiting for an invoice right now.</AlertDescription>
      </Alert>
    )
  }

  // Newest work order per job, matching the server's approval gate.
  const workOrder = workOrders.find((w) => w.job_id === jobId)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Build an invoice</CardTitle>
        <CardDescription>Pick a completed job. Jobs with an approved work order are billed exactly as signed.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <select className={`${inputClass} w-full`} value={jobId} onChange={(e) => setJobId(e.target.value)}>
          <option value="">Choose a completed job…</option>
          {completedJobs.map((j) => {
            const wo = workOrders.find((w) => w.job_id === j.job_id)
            return (
              <option key={j.job_id} value={j.job_id}>
                {j.job_type} — {j.customer_name}
                {wo ? ` (${wo.work_order_number}: ${wo.status})` : ""}
              </option>
            )
          })}
        </select>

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
          <span className="text-muted-foreground">{new Date(p.received_on).toLocaleDateString(undefined, { timeZone: "UTC" })} · {p.recorded_by_name ?? "—"}</span>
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

export default function InvoicesPage() {
  const queryClient = useQueryClient()
  const [initialJobId, setInitialJobId] = useState("")
  const [payingId, setPayingId] = useState<string | null>(null)
  const [historyId, setHistoryId] = useState<string | null>(null)

  // Deep link from the Work Orders page: /invoices?jobId=...
  useEffect(() => {
    setInitialJobId(new URLSearchParams(window.location.search).get("jobId") ?? "")
  }, [])

  const jobsQuery = useQuery({ queryKey: ["jobs"], queryFn: () => fetchJson<Job[]>("/api/jobs") })
  const priceBookQuery = useQuery({ queryKey: ["pricebook"], queryFn: () => fetchJson<PriceBookItem[]>("/api/pricebook") })
  const workOrdersQuery = useQuery({ queryKey: ["work-orders"], queryFn: () => fetchJson<WorkOrder[]>("/api/work-orders") })
  const invoicesQuery = useQuery({ queryKey: ["invoices"], queryFn: () => fetchJson<Invoice[]>("/api/invoices") })

  const completedJobs = (jobsQuery.data ?? []).filter((j) => j.status === "COMPLETED")
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["invoices"] })
    queryClient.invalidateQueries({ queryKey: ["dashboard"] })
  }

  return (
    <main className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Invoices</h1>
          <p className="text-sm text-muted-foreground">
            Record payments taken in person or on your card terminal. No card details are stored here.
          </p>
        </div>
        <HelpLink slug="invoices-payments" />
      </div>

      {invoicesQuery.error && <p className="text-sm text-destructive">{(invoicesQuery.error as Error).message}</p>}

      <CreateInvoiceCard
        completedJobs={completedJobs}
        workOrders={workOrdersQuery.data ?? []}
        priceBook={priceBookQuery.data ?? []}
        initialJobId={initialJobId}
        onCreated={() => {
          refresh()
          queryClient.invalidateQueries({ queryKey: ["jobs"] })
        }}
      />

      <Card>
        <CardHeader>
          <CardTitle>All invoices</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Invoice #</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Job</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Total</TableHead>
                <TableHead>Balance due</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(invoicesQuery.data ?? []).map((inv) => {
                const payable = inv.status === "SENT" || inv.status === "PARTIALLY_PAID"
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
                      <Badge className={invoiceStatusColor[inv.status] ?? ""}>{inv.status}</Badge>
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
              {!invoicesQuery.isLoading && (invoicesQuery.data?.length ?? 0) === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                    No invoices yet.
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
