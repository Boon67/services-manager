"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { FilterSelect, SortableHead, TableToolbar, noMatchText, useTableControls } from "@/components/data-table"
import { CustomerSelect, type CustomerOption } from "@/components/customer-select"

import { TierManager } from "@/components/tier-manager"
import { HelpLink } from "@/components/help-link"
import { formatDay, localToday } from "@/lib/dates"
export const dynamic = "force-dynamic"

interface Tier {
  tier_id: string
  name: string
  visits_per_year: number
  discount_pct: string
  annual_price: string
  includes_diagnostic: boolean
  includes_no_overtime: boolean
  priority_scheduling: boolean
}
interface Agreement {
  agreement_id: string
  agreement_number: string
  status: string
  start_date: string
  end_date: string
  auto_renew: boolean
  customer_name: string
  customer_id: string
  tier_name: string
  tier_id: string
  discount_pct: string
  annual_price: string
  visits_per_year: number
  next_visit_month: string | null
  next_visit_type: string | null
}
type Customer = CustomerOption

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
  return data
}

async function postJson(url: string, body?: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
  return data
}

const currency = (n: number | string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n))

const formatDate = (d: string | null) => formatDay(d)

const statusColor: Record<string, string> = {
  ACTIVE: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  EXPIRED: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  CANCELLED: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200",
  PENDING_RENEWAL: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
}

const tierBadgeColor: Record<string, string> = {
  Gold: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  Silver: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
  Bronze: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200",
}

const tierBorderColor: Record<string, string> = { Gold: "border-amber-400", Silver: "border-gray-400", Bronze: "border-orange-400" }

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background"

function TierCard({ tier }: { tier: Tier }) {
  const perks = [
    tier.includes_diagnostic && "Free diagnostic",
    tier.includes_no_overtime && "No overtime charges",
    tier.priority_scheduling && "Priority scheduling",
  ].filter(Boolean) as string[]
  return (
    <Card className={`border-2 ${tierBorderColor[tier.name] ?? ""}`}>
      <CardHeader>
        <CardTitle>{tier.name}</CardTitle>
        <CardDescription className="text-xl font-semibold text-foreground">
          {currency(tier.annual_price)}
          <span className="text-sm font-normal text-muted-foreground"> / year</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="text-sm space-y-1">
        <div>{tier.visits_per_year} maintenance visit{tier.visits_per_year === 1 ? "" : "s"} per year</div>
        <div>{Number(tier.discount_pct)}% off repairs</div>
        {perks.map((p) => (
          <div key={p}>✓ {p}</div>
        ))}
      </CardContent>
    </Card>
  )
}

function CreateAgreementCard({ tiers, customers, onCreated }: { tiers: Tier[]; customers: Customer[]; onCreated: () => void }) {
  const [customerId, setCustomerId] = useState("")
  const [tierId, setTierId] = useState("")
  const [startDate, setStartDate] = useState(() => localToday())

  const create = useMutation({
    mutationFn: () => postJson("/api/agreements", { customerId, tierId, startDate }),
    onSuccess: () => {
      setCustomerId("")
      setTierId("")
      onCreated()
    },
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>New agreement</CardTitle>
        <CardDescription>Enroll a customer in an annual maintenance program.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <CustomerSelect customers={customers} value={customerId} onChange={setCustomerId} />
        <div className="flex flex-wrap gap-4">
          {tiers.map((t) => (
            <label key={t.tier_id} className="flex items-center gap-2 text-sm">
              <input type="radio" name="tier" value={t.tier_id} checked={tierId === t.tier_id} onChange={() => setTierId(t.tier_id)} />
              {t.name} ({currency(t.annual_price)})
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          Start date
          <input type="date" className={inputClass} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        {create.error && <p className="text-sm text-destructive">{(create.error as Error).message}</p>}
        <Button onClick={() => create.mutate()} disabled={!customerId || !tierId || !startDate || create.isPending}>
          {create.isPending ? "Creating…" : "Create agreement"}
        </Button>
      </CardContent>
    </Card>
  )
}

export default function AgreementsPage() {
  const queryClient = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [showTiers, setShowTiers] = useState(false)
  const tiersQuery = useQuery({ queryKey: ["agreement-tiers"], queryFn: () => fetchJson<Tier[]>("/api/agreement-tiers") })
  const customersQuery = useQuery({ queryKey: ["customers"], queryFn: () => fetchJson<Customer[]>("/api/customers") })
  const agreementsQuery = useQuery({ queryKey: ["agreements"], queryFn: () => fetchJson<Agreement[]>("/api/agreements") })

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["agreements"] })
  const action = useMutation({
    mutationFn: ({ id, kind }: { id: string; kind: "renew" | "cancel" }) => postJson(`/api/agreements/${id}/${kind}`),
    onSuccess: refresh,
  })

  const [statusFilter, setStatusFilter] = useState("")
  const [tierFilter, setTierFilter] = useState("")
  const table = useTableControls(agreementsQuery.data, {
    filter: (a) => (!statusFilter || a.status === statusFilter) && (!tierFilter || a.tier_name === tierFilter),
    search: (a) => [a.agreement_number, a.customer_name, a.tier_name, a.status, a.next_visit_type],
    sorters: {
      number: (a) => a.agreement_number,
      customer: (a) => a.customer_name,
      tier: (a) => a.tier_name,
      status: (a) => a.status,
      dates: (a) => a.end_date,
      price: (a) => Number(a.annual_price),
      next: (a) => a.next_visit_month,
    },
  })
  const agreements = table.rows

  return (
    <main className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Maintenance Programs</h1>
          <p className="text-sm text-muted-foreground">
            Sell annual HVAC maintenance plans: scheduled tune-ups, repair discounts, and priority service for members.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setShowTiers((s) => !s)}>{showTiers ? "Done" : "Manage tiers"}</Button>
          <Button onClick={() => setShowForm((s) => !s)} variant={showForm ? "outline" : "default"}>
            {showForm ? "Close" : "New agreement"}
          </Button>
          <HelpLink slug="agreements" />
        </div>
      </div>

      {showTiers && <TierManager />}

      {tiersQuery.error && <p className="text-sm text-destructive">{(tiersQuery.error as Error).message}</p>}
      <div className="grid gap-4 md:grid-cols-3">
        {(tiersQuery.data ?? []).map((t) => (
          <TierCard key={t.tier_id} tier={t} />
        ))}
      </div>

      {showForm && (
        <CreateAgreementCard
          tiers={tiersQuery.data ?? []}
          customers={customersQuery.data ?? []}
          onCreated={() => {
            refresh()
            setShowForm(false)
          }}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>All agreements</CardTitle>
        </CardHeader>
        <CardContent>
          {agreementsQuery.error && <p className="text-sm text-destructive">{(agreementsQuery.error as Error).message}</p>}
          {action.error && <p className="text-sm text-destructive">{(action.error as Error).message}</p>}
          <TableToolbar search={table.search} onSearch={table.setSearch} placeholder="Search agreement #, customer…" shown={agreements.length} total={table.total}>
            <FilterSelect label="Status" value={statusFilter} onChange={setStatusFilter}
              options={["ACTIVE", "PENDING_RENEWAL", "EXPIRED", "CANCELLED"].map((v) => ({ value: v, label: v.replace("_", " ").toLowerCase() }))} />
            <FilterSelect label="Tier" value={tierFilter} onChange={setTierFilter}
              options={[...new Set((agreementsQuery.data ?? []).map((a) => a.tier_name))].map((t) => ({ value: t, label: t }))} />
          </TableToolbar>
          <Table>
            <TableHeader>
              <TableRow>
                <SortableHead label="Agreement #" sortKey="number" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Customer" sortKey="customer" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Tier" sortKey="tier" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Status" sortKey="status" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Start / End" sortKey="dates" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Annual Price" sortKey="price" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Next Visit" sortKey="next" sort={table.sort} onSort={table.toggleSort} />
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {agreements.map((a) => (
                <TableRow key={a.agreement_id}>
                  <TableCell className="font-mono text-sm">{a.agreement_number}</TableCell>
                  <TableCell>{a.customer_name}</TableCell>
                  <TableCell>
                    <Badge className={tierBadgeColor[a.tier_name] ?? ""}>{a.tier_name}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge className={statusColor[a.status] ?? ""}>{a.status}</Badge>
                  </TableCell>
                  <TableCell className="text-sm">{formatDate(a.start_date)} – {formatDate(a.end_date)}</TableCell>
                  <TableCell className="font-medium">{currency(a.annual_price)}</TableCell>
                  <TableCell className="text-sm">
                    {a.next_visit_month ? (
                      <span>
                        {a.next_visit_month}
                        {a.next_visit_type && <span className="text-muted-foreground"> · {a.next_visit_type}</span>}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right space-x-2 whitespace-nowrap">
                    {(a.status === "ACTIVE" || a.status === "PENDING_RENEWAL") && (
                      <Button size="sm" variant="outline" disabled={action.isPending} onClick={() => action.mutate({ id: a.agreement_id, kind: "renew" })}>
                        Renew
                      </Button>
                    )}
                    {a.status === "ACTIVE" && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={action.isPending}
                        onClick={() => {
                          if (window.confirm(`Cancel agreement ${a.agreement_number} for ${a.customer_name}?`)) {
                            action.mutate({ id: a.agreement_id, kind: "cancel" })
                          }
                        }}
                      >
                        Cancel
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {!agreementsQuery.isLoading && agreements.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="text-center text-muted-foreground py-8">{noMatchText(table.total, "No agreements yet.")}</TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  )
}
