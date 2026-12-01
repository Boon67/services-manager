"use client"

import { Fragment, useState } from "react"
import Link from "next/link"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { HelpLink } from "@/components/help-link"
import { SearchSelect } from "@/components/search-select"
import { FilterSelect, SortableHead, TableToolbar, noMatchText, useTableControls } from "@/components/data-table"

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
  unit_price: string
  line_total: string
}
interface WorkOrder {
  work_order_id: string
  work_order_number: string
  status: string
  subtotal: string
  tax_amount: string
  total: string
  approved_by_name: string | null
  approved_at: string | null
  customer_name: string
  job_id: string
  job_type: string
  job_status: string
  line_items: WorkOrderLine[]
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

const currency = (n: number | string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n))

const workOrderStatusColor: Record<string, string> = {
  DRAFT: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  SENT: "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200",
  APPROVED: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  DECLINED: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
}

function CreateWorkOrderCard({ jobs, priceBook, onCreated }: { jobs: Job[]; priceBook: PriceBookItem[]; onCreated: () => void }) {
  // Start unselected rather than from jobs[0]/priceBook[0]: those lists may not
  // have loaded yet when this component mounts.
  const [jobId, setJobId] = useState("")
  const [lines, setLines] = useState<LineDraft[]>([])
  const [selectedItem, setSelectedItem] = useState("")
  const [quantity, setQuantity] = useState(1)

  const create = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/work-orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId, lineItems: lines }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "Failed to create work order")
      return data
    },
    onSuccess: () => {
      setLines([])
      setJobId("")
      onCreated()
    },
  })

  const addLine = () => {
    const item = priceBook.find((p) => p.price_book_item_id === selectedItem)
    if (!item || !(quantity > 0)) return
    setLines((prev) => [...prev, { priceBookItemId: item.price_book_item_id, description: item.name, quantity, unitPrice: Number(item.unit_price) }])
  }

  const lineTotal = lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0)

  if (jobs.length === 0) {
    return (
      <Alert>
        <AlertDescription>No jobs available to build a work order for right now.</AlertDescription>
      </Alert>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Draft a work order</CardTitle>
        <CardDescription>
          Price out parts and labor for a job. The technician gets the customer&apos;s signature in person on the
          mobile app before the job can be invoiced.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <SearchSelect
          ariaLabel="Job"
          placeholder="Type a customer or job type…"
          value={jobId}
          onChange={setJobId}
          options={jobs.map((j) => ({ value: j.job_id, label: `${j.customer_name} — ${j.job_type}`, hint: j.status.toLowerCase().replace("_", " ") }))}
        />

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
            className="border rounded-md h-9 px-2 text-sm bg-background w-20"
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
            <div className="flex justify-between font-medium pt-1 border-t">
              <span>Subtotal</span>
              <span>{currency(lineTotal)}</span>
            </div>
          </div>
        )}

        {create.error && <p className="text-sm text-destructive">{(create.error as Error).message}</p>}

        <Button onClick={() => create.mutate()} disabled={!jobId || lines.length === 0 || create.isPending}>
          {create.isPending ? "Creating…" : "Create work order"}
        </Button>
      </CardContent>
    </Card>
  )
}

export default function WorkOrdersPage() {
  const queryClient = useQueryClient()
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const jobsQuery = useQuery({ queryKey: ["jobs"], queryFn: () => fetchJson<Job[]>("/api/jobs") })
  const priceBookQuery = useQuery({ queryKey: ["pricebook"], queryFn: () => fetchJson<PriceBookItem[]>("/api/pricebook") })
  const workOrdersQuery = useQuery({ queryKey: ["work-orders"], queryFn: () => fetchJson<WorkOrder[]>("/api/work-orders") })

  const workOrders = workOrdersQuery.data ?? []
  const [statusFilter, setStatusFilter] = useState("")
  const table = useTableControls(workOrdersQuery.data, {
    filter: (w) => !statusFilter || w.status === statusFilter,
    search: (w) => [w.work_order_number, w.customer_name, w.job_type, w.approved_by_name, w.status],
    sorters: {
      number: (w) => w.work_order_number,
      customer: (w) => w.customer_name,
      job: (w) => w.job_type,
      status: (w) => w.status,
      total: (w) => Number(w.total),
      approved: (w) => w.approved_at,
    },
  })
  // Only jobs that are still open and don't already have a work order.
  const jobsWithWorkOrder = new Set(workOrders.map((w) => w.job_id))
  const eligibleJobs = (jobsQuery.data ?? []).filter(
    (j) => !jobsWithWorkOrder.has(j.job_id) && j.status !== "CANCELLED" && j.status !== "INVOICED",
  )

  return (
    <main className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">Work Orders</h1><HelpLink slug="work-orders" /></div>
        <p className="text-sm text-muted-foreground">
          Customer approval (drawn signature) happens in person on the technician&apos;s phone — not built here. This
          is a good-practice signature capture, not a lawyer-reviewed e-signature-compliance implementation.
        </p>
      </div>

      <CreateWorkOrderCard
        jobs={eligibleJobs}
        priceBook={priceBookQuery.data ?? []}
        onCreated={() => {
          queryClient.invalidateQueries({ queryKey: ["work-orders"] })
        }}
      />

      <Card>
        <CardHeader>
          <CardTitle>All work orders</CardTitle>
        </CardHeader>
        <CardContent>
          <TableToolbar search={table.search} onSearch={table.setSearch} placeholder="Search WO #, customer, job…" shown={table.rows.length} total={table.total}>
            <FilterSelect label="Status" value={statusFilter} onChange={setStatusFilter}
              options={["DRAFT", "SENT", "APPROVED", "DECLINED"].map((v) => ({ value: v, label: v.toLowerCase() }))} />
          </TableToolbar>
          <Table>
            <TableHeader>
              <TableRow>
                <SortableHead label="Work Order #" sortKey="number" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Customer" sortKey="customer" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Job" sortKey="job" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Status" sortKey="status" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Total" sortKey="total" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Approved by" sortKey="approved" sort={table.sort} onSort={table.toggleSort} />
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.rows.map((wo) => (
                <Fragment key={wo.work_order_id}>
                <TableRow>
                  <TableCell className="font-mono text-sm">
                    <button
                      type="button"
                      className="underline-offset-2 hover:underline"
                      onClick={() => setExpandedId(expandedId === wo.work_order_id ? null : wo.work_order_id)}
                    >
                      {expandedId === wo.work_order_id ? "▾" : "▸"} {wo.work_order_number}
                    </button>
                  </TableCell>
                  <TableCell>{wo.customer_name}</TableCell>
                  <TableCell>{wo.job_type}</TableCell>
                  <TableCell>
                    <Badge className={workOrderStatusColor[wo.status] ?? ""}>{wo.status}</Badge>
                  </TableCell>
                  <TableCell className="font-medium">{currency(wo.total)}</TableCell>
                  <TableCell className="text-sm">
                    {wo.approved_by_name ? (
                      <span>
                        {wo.approved_by_name}
                        {wo.approved_at && (
                          <span className="text-muted-foreground"> · {new Date(wo.approved_at).toLocaleDateString()}</span>
                        )}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {wo.status === "APPROVED" && wo.job_status === "COMPLETED" && (
                      <Button size="sm" variant="outline" asChild>
                        <Link href={`/invoices?jobId=${wo.job_id}`}>Create invoice</Link>
                      </Button>
                    )}
                    {wo.status === "APPROVED" && wo.job_status !== "COMPLETED" && wo.job_status !== "INVOICED" && (
                      <span className="text-xs text-muted-foreground">Invoice once job is completed</span>
                    )}
                    {wo.job_status === "INVOICED" && <span className="text-xs text-muted-foreground">Invoiced</span>}
                  </TableCell>
                </TableRow>
                {expandedId === wo.work_order_id && (
                  <TableRow>
                    <TableCell colSpan={7} className="bg-muted/50">
                      <div className="text-sm space-y-1 max-w-md">
                        {wo.line_items.map((l, i) => (
                          <div key={i} className="flex justify-between">
                            <span>
                              {Number(l.quantity)} × {l.description}
                            </span>
                            <span>{currency(l.line_total)}</span>
                          </div>
                        ))}
                        <div className="flex justify-between pt-1 border-t">
                          <span>Subtotal</span>
                          <span>{currency(wo.subtotal)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Tax</span>
                          <span>{currency(wo.tax_amount)}</span>
                        </div>
                        <div className="flex justify-between font-medium">
                          <span>Total</span>
                          <span>{currency(wo.total)}</span>
                        </div>
                      </div>
                    </TableCell>
                  </TableRow>
                )}
                </Fragment>
              ))}
              {!workOrdersQuery.isLoading && table.rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                    {noMatchText(table.total, "No work orders yet.")}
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
