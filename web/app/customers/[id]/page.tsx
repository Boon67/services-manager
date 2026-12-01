"use client"

import { Fragment, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { AddLocationForm, EditCustomerForm, EquipmentForm } from "@/components/customer-forms"
import { HelpLink } from "@/components/help-link"
import { PhotoGallery, type Photo } from "@/components/photo-gallery"
import { Camera } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { FilterSelect, SortableHead, TableToolbar, noMatchText, useTableControls } from "@/components/data-table"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDay } from "@/lib/dates"

export const dynamic = "force-dynamic"

type Str = string | null
interface Equipment {
  equipment_id: string; equipment_type: string; manufacturer: Str; model: Str; serial_number: Str
  tonnage: number | null; seer_afue_rating: number | null; refrigerant_type: Str; install_date: Str
  warranty_expires: Str; warranty_active: boolean; last_service_date: Str; location_on_site: Str
  condition: Str; recommend_replacement: boolean; replacement_reason: Str; notes: Str
}
interface Location { location_id: string; address: string; access_notes: Str; hazard_notes: Str; equipment: Equipment[] }
interface Agreement {
  agreement_id: string; agreement_number: string; status: string; start_date: string; end_date: string
  auto_renew: boolean; tier_name: string; discount_pct: number; annual_price: number; visits_per_year: number
  includes_diagnostic: boolean; includes_no_overtime: boolean
  visits: { visit_id: string; scheduled_month: string; visit_type: string; status: string }[]
}
interface Job {
  job_id: string; job_type: string; status: string; priority: string; created_at: string; updated_at: string
  equipment_id: Str; equipment_type: Str; manufacturer: Str; model: Str
}
interface CustomerDetail {
  customer: { customer_id: string; name: string; customer_type: string; primary_phone: string; email: string; created_at: string }
  locations: Location[]
  agreements: Agreement[]
  recentJobs: Job[]
  financials: { totalInvoiced: number; totalPaid: number; totalOutstanding: number; jobCount: number }
}

async function fetchCustomer(id: string): Promise<CustomerDetail> {
  const res = await fetch(`/api/customers/${id}`)
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? "Failed to load customer")
  return data
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
const money = (n: number | null | undefined) => usd.format(Number(n ?? 0))
const date = (d: string | null | undefined) => formatDay(d)

const tierClass: Record<string, string> = { GOLD: "bg-amber-500 text-white", SILVER: "bg-gray-400 text-white", BRONZE: "bg-orange-500 text-white" }
const statusClass: Record<string, string> = {
  ACTIVE: "bg-emerald-500 text-white",
  COMPLETED: "bg-emerald-500 text-white",
  EXPIRED: "bg-zinc-400 text-white",
  CANCELLED: "bg-red-500 text-white",
  PENDING_RENEWAL: "bg-amber-500 text-white",
  SCHEDULED: "bg-amber-500 text-white",
}
const conditionClass: Record<string, string> = { GREEN: "bg-emerald-500", YELLOW: "bg-amber-500", RED: "bg-red-500" }

const TierBadge = ({ tier }: { tier: string }) => <Badge className={tierClass[tier?.toUpperCase()] ?? ""}>{tier}</Badge>

function StatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={statusClass[status] ? "default" : "secondary"} className={statusClass[status] ?? ""}>
      {status.replace(/_/g, " ")}
    </Badge>
  )
}

function EquipmentTab({ customerId, locations, onChange }: { customerId: string; locations: Location[]; onChange: () => void }) {
  const [addingTo, setAddingTo] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [addingLocation, setAddingLocation] = useState(false)
  const [photosFor, setPhotosFor] = useState<string | null>(null)
  const done = () => { setAddingTo(null); setEditing(null); setAddingLocation(false); onChange() }
  const { data: photos } = useQuery<Photo[]>({
    queryKey: ["photos", `customerId=${customerId}`],
    queryFn: async () => { const r = await fetch(`/api/photos?customerId=${customerId}`); return r.ok ? r.json() : [] },
  })
  const photoCount = (equipmentId: string) => photos?.filter((p) => p.equipment_id === equipmentId).length ?? 0
  return (
    <div className="space-y-6">
      {locations.length === 0 && <p className="text-sm text-muted-foreground">No service locations.</p>}
      {locations.map((loc) => (
        <Card key={loc.location_id}>
          <CardHeader>
            <CardTitle className="text-base flex items-center justify-between gap-2">
              {loc.address}
              <Button size="sm" variant="outline" onClick={() => { setEditing(null); setAddingTo(loc.location_id) }}>Add equipment</Button>
            </CardTitle>
            <CardDescription>
              {loc.access_notes && <span className="block">Access: {loc.access_notes}</span>}
              {loc.hazard_notes && <span className="block text-amber-600 dark:text-amber-400">⚠ {loc.hazard_notes}</span>}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {addingTo === loc.location_id && <EquipmentForm locationId={loc.location_id} onDone={done} onCancel={() => setAddingTo(null)} />}
            <Table>
              <TableHeader>
                <TableRow>
                  {["Type", "Make / Model", "Serial", "Tons", "SEER/AFUE", "Refrigerant", "Installed", "Warranty", "Condition", "Photos"].map((h) => <TableHead key={h}>{h}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {loc.equipment.map((e) => editing === e.equipment_id ? (
                  <TableRow key={e.equipment_id}>
                    <TableCell colSpan={10}><EquipmentForm initial={e} onDone={done} onCancel={() => setEditing(null)} /></TableCell>
                  </TableRow>
                ) : (
                  <Fragment key={e.equipment_id}>
                  <TableRow className="cursor-pointer" title="Click to edit" onClick={() => { setAddingTo(null); setEditing(e.equipment_id) }}>
                    <TableCell className="font-medium">{e.equipment_type}</TableCell>
                    <TableCell>{[e.manufacturer, e.model].filter(Boolean).join(" ") || "—"}</TableCell>
                    <TableCell className="text-xs">{e.serial_number ?? "—"}</TableCell>
                    <TableCell>{e.tonnage ?? "—"}</TableCell>
                    <TableCell>{e.seer_afue_rating ?? "—"}</TableCell>
                    <TableCell>{e.refrigerant_type ?? "—"}</TableCell>
                    <TableCell>{date(e.install_date)}</TableCell>
                    <TableCell className="text-xs">
                      {e.warranty_active ? (
                        <span className="text-emerald-600">Active until {date(e.warranty_expires)}</span>
                      ) : (
                        <span className="text-muted-foreground">Expired</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className={`inline-block h-2.5 w-2.5 rounded-full ${conditionClass[e.condition ?? ""] ?? "bg-zinc-300"}`} />
                        <span className="text-xs">{e.condition ?? "—"}</span>
                        {e.recommend_replacement && (
                          <Badge className="bg-red-500 text-white" title={e.replacement_reason ?? undefined}>Replace</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Button size="sm" variant={photosFor === e.equipment_id ? "default" : "outline"} title="Photos of this equipment"
                        onClick={(ev) => { ev.stopPropagation(); setPhotosFor(photosFor === e.equipment_id ? null : e.equipment_id) }}>
                        <Camera className="h-4 w-4" /> {photoCount(e.equipment_id)}
                      </Button>
                    </TableCell>
                  </TableRow>
                  {photosFor === e.equipment_id && (
                    <TableRow>
                      <TableCell colSpan={10} className="bg-muted/30">
                        <PhotoGallery scope={{ equipmentId: e.equipment_id }} locations={[loc]}
                          title={`Photos — ${[e.manufacturer, e.model].filter(Boolean).join(" ") || e.equipment_type}`} />
                      </TableCell>
                    </TableRow>
                  )}
                  </Fragment>
                ))}
                {loc.equipment.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={10} className="text-center text-muted-foreground py-6">No equipment on file.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ))}
      {addingLocation ? (
        <Card><CardContent className="pt-6"><AddLocationForm customerId={customerId} onDone={done} onCancel={() => setAddingLocation(false)} /></CardContent></Card>
      ) : (
        <Button variant="outline" size="sm" onClick={() => setAddingLocation(true)}>Add service location</Button>
      )}
    </div>
  )
}

function HistoryTab({ jobs }: { jobs: Job[] }) {
  const [statusFilter, setStatusFilter] = useState("")
  const table = useTableControls(jobs, {
    filter: (j) => !statusFilter || j.status === statusFilter,
    search: (j) => [j.job_type, j.status, j.priority, j.equipment_type, j.manufacturer, j.model],
    sorters: {
      date: (j) => j.created_at,
      type: (j) => j.job_type,
      status: (j) => j.status,
      priority: (j) => j.priority,
      equipment: (j) => j.equipment_type,
    },
    initialSort: { key: "date", dir: "desc" },
  })
  const h = (label: string, key: string) => <SortableHead label={label} sortKey={key} sort={table.sort} onSort={table.toggleSort} />
  return (
    <Card>
      <CardContent className="pt-6">
        <TableToolbar search={table.search} onSearch={table.setSearch} placeholder="Search job history…" shown={table.rows.length} total={table.total}>
          <FilterSelect label="Status" value={statusFilter} onChange={setStatusFilter}
            options={[...new Set(jobs.map((j) => j.status))].map((v) => ({ value: v, label: v.toLowerCase().replace("_", " ") }))} />
        </TableToolbar>
        <Table>
          <TableHeader>
            <TableRow>
              {h("Date", "date")}{h("Job type", "type")}{h("Status", "status")}{h("Priority", "priority")}{h("Equipment", "equipment")}
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.rows.map((j) => (
              <TableRow key={j.job_id}>
                <TableCell>{date(j.created_at)}</TableCell>
                <TableCell className="font-medium">{j.job_type}</TableCell>
                <TableCell><StatusBadge status={j.status} /></TableCell>
                <TableCell>{j.priority}</TableCell>
                <TableCell>
                  {j.equipment_type ? `${j.equipment_type} · ${[j.manufacturer, j.model].filter(Boolean).join(" ")}` : "—"}
                </TableCell>
              </TableRow>
            ))}
            {table.rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground py-8">{noMatchText(table.total, "No jobs yet.")}</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

function AgreementsTab({ agreements }: { agreements: Agreement[] }) {
  if (agreements.length === 0) return <p className="text-sm text-muted-foreground">No service agreements.</p>
  return (
    <div className="space-y-6">
      {agreements.map((a) => (
        <Card key={a.agreement_id}>
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                {a.agreement_number} <TierBadge tier={a.tier_name} /> <StatusBadge status={a.status} />
              </CardTitle>
              <CardDescription>
                {date(a.start_date)} – {date(a.end_date)} · {money(a.annual_price)}/yr · {a.visits_per_year} visits/yr
                {a.discount_pct ? ` · ${a.discount_pct}% discount` : ""}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              Auto-renew
              <span className={`relative inline-flex h-5 w-9 rounded-full ${a.auto_renew ? "bg-emerald-500" : "bg-zinc-300"}`}>
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${a.auto_renew ? "left-4" : "left-0.5"}`} />
              </span>
            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  {["Month", "Visit type", "Status"].map((h) => <TableHead key={h}>{h}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {a.visits.map((v) => (
                  <TableRow key={v.visit_id}>
                    <TableCell>{date(v.scheduled_month)}</TableCell>
                    <TableCell>{v.visit_type}</TableCell>
                    <TableCell><StatusBadge status={v.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

const tabs = [{ key: "equipment", label: "Equipment" }, { key: "photos", label: "Photos" }, { key: "history", label: "Service History" }, { key: "agreements", label: "Agreements" }] as const

export default function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [tab, setTab] = useState<(typeof tabs)[number]["key"]>("equipment")
  const qc = useQueryClient()
  const [editingCustomer, setEditingCustomer] = useState(false)
  const { data, error, isLoading } = useQuery({ queryKey: ["customer", id], queryFn: () => fetchCustomer(id) })
  const refresh = () => qc.invalidateQueries({ queryKey: ["customer", id] })

  if (isLoading) {
    return (
      <main className="p-6 max-w-6xl mx-auto space-y-6">
        <Skeleton className="h-8 w-64" />
        <div className="grid gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}
        </div>
        <Skeleton className="h-64" />
      </main>
    )
  }

  if (error || !data) {
    return (
      <main className="p-6 max-w-6xl mx-auto space-y-4">
        <Link href="/customers" className="text-sm text-muted-foreground hover:underline">← All Customers</Link>
        <p className="text-sm text-destructive">{(error as Error)?.message ?? "Customer not found"}</p>
      </main>
    )
  }

  const { customer, financials } = data
  const active = data.agreements.find((a) => a.status === "ACTIVE")
  const stats = [
    { label: "Jobs", value: String(financials.jobCount) },
    { label: "Total invoiced", value: money(financials.totalInvoiced) },
    { label: "Total paid", value: money(financials.totalPaid) },
    { label: "Outstanding", value: money(financials.totalOutstanding) },
  ]

  return (
    <main className="p-6 max-w-6xl mx-auto space-y-6">
      <Link href="/customers" className="text-sm text-muted-foreground hover:underline">← All Customers</Link>

      {editingCustomer ? (
        <EditCustomerForm customer={customer} onCancel={() => setEditingCustomer(false)} onDone={() => { setEditingCustomer(false); refresh() }} />
      ) : (
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold">{customer.name}</h1>
          <Button size="sm" variant="ghost" onClick={() => setEditingCustomer(true)}>Edit</Button>
          <span className="ml-auto"><HelpLink slug="customers" /></span>
          <Badge variant={customer.customer_type === "COMMERCIAL" ? "default" : "secondary"}>
            {customer.customer_type === "COMMERCIAL" ? "Commercial" : "Residential"}
          </Badge>
          {active && <TierBadge tier={active.tier_name} />}
        </div>
        <p className="text-sm text-muted-foreground">
          {[customer.primary_phone, customer.email].filter(Boolean).join(" · ")}
        </p>
      </div>
      )}

      <div className="grid gap-4 sm:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label}>
            <CardHeader className="pb-2">
              <CardDescription>{s.label}</CardDescription>
              <CardTitle className="text-2xl">{s.value}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>

      <div className="flex gap-2 border-b pb-2">
        {tabs.map((t) => (
          <Button key={t.key} size="sm" variant={tab === t.key ? "default" : "ghost"} onClick={() => setTab(t.key)}>
            {t.label}
          </Button>
        ))}
      </div>

      {tab === "equipment" && <EquipmentTab customerId={customer.customer_id} locations={data.locations} onChange={refresh} />}
      {tab === "photos" && (
        <Card><CardContent className="pt-6"><PhotoGallery scope={{ customerId: customer.customer_id }} locations={data.locations} title="All photos" /></CardContent></Card>
      )}
      {tab === "history" && <HistoryTab jobs={data.recentJobs} />}
      {tab === "agreements" && <AgreementsTab agreements={data.agreements} />}
    </main>
  )
}
