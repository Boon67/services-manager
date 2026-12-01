"use client"

import { useState } from "react"
import Link from "next/link"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { FilterSelect, SortableHead, TableToolbar, noMatchText, useTableControls } from "@/components/data-table"
import { HelpLink } from "@/components/help-link"

export const dynamic = "force-dynamic"

interface Customer {
  customer_id: string
  name: string
  customer_type: string
  primary_phone: string
  email: string
  address: string
  access_notes: string | null
  hazard_notes: string | null
  job_count: string
}

async function fetchCustomers(): Promise<Customer[]> {
  const res = await fetch("/api/customers")
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? "Failed to load customers")
  return data
}

const emptyForm = {
  name: "",
  customerType: "RESIDENTIAL",
  primaryPhone: "",
  email: "",
  address: "",
  accessNotes: "",
  hazardNotes: "",
}

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background w-full"

function NewCustomerCard({ onDone }: { onDone: () => void }) {
  const [form, setForm] = useState(emptyForm)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof emptyForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm({ ...form, [k]: e.target.value })

  const create = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "Failed to create customer")
      return data
    },
    onSuccess: () => {
      setForm(emptyForm)
      setError(null)
      onDone()
    },
    onError: (e: Error) => setError(e.message),
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>New customer</CardTitle>
        <CardDescription>Creates the customer and their first service location.</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-3 sm:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault()
            create.mutate()
          }}
        >
          <label className="text-sm space-y-1 sm:col-span-2">
            <span className="text-muted-foreground">Name *</span>
            <input required className={inputClass} value={form.name} onChange={set("name")} />
          </label>
          <label className="text-sm space-y-1">
            <span className="text-muted-foreground">Type</span>
            <select className={inputClass} value={form.customerType} onChange={set("customerType")}>
              <option value="RESIDENTIAL">Residential</option>
              <option value="COMMERCIAL">Commercial</option>
            </select>
          </label>
          <label className="text-sm space-y-1">
            <span className="text-muted-foreground">Phone</span>
            <input type="tel" className={inputClass} value={form.primaryPhone} onChange={set("primaryPhone")} />
          </label>
          <label className="text-sm space-y-1 sm:col-span-3">
            <span className="text-muted-foreground">Service address *</span>
            <input required className={inputClass} value={form.address} onChange={set("address")} />
          </label>
          <label className="text-sm space-y-1">
            <span className="text-muted-foreground">Email</span>
            <input type="email" className={inputClass} value={form.email} onChange={set("email")} />
          </label>
          <label className="text-sm space-y-1 sm:col-span-2">
            <span className="text-muted-foreground">Access notes</span>
            <input className={inputClass} value={form.accessNotes} onChange={set("accessNotes")} />
          </label>
          <label className="text-sm space-y-1 sm:col-span-2">
            <span className="text-muted-foreground">Hazard notes</span>
            <input className={inputClass} value={form.hazardNotes} onChange={set("hazardNotes")} />
          </label>
          <div className="sm:col-span-4 flex items-center gap-3">
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Saving…" : "Create customer"}
            </Button>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

export default function CustomersPage() {
  const queryClient = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [typeFilter, setTypeFilter] = useState("")
  const { data, error, isLoading } = useQuery({ queryKey: ["customers"], queryFn: fetchCustomers })

  const table = useTableControls(data, {
    filter: (c) => !typeFilter || c.customer_type === typeFilter,
    search: (c) => [c.name, c.address, c.primary_phone, c.primary_phone?.replace(/\D/g, ""), c.email, c.access_notes, c.hazard_notes],
    sorters: {
      name: (c) => c.name,
      type: (c) => c.customer_type,
      address: (c) => c.address,
      phone: (c) => c.primary_phone,
      jobs: (c) => Number(c.job_count),
    },
    initialSort: { key: "name", dir: "asc" },
  })
  const customers = table.rows

  return (
    <main className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">Customers</h1><HelpLink slug="customers" /></div>
          <p className="text-sm text-muted-foreground">Customer records and service locations.</p>
        </div>
        <Button variant={showForm ? "outline" : "default"} onClick={() => setShowForm(!showForm)}>
          {showForm ? "Close" : "New customer"}
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}

      {showForm && (
        <NewCustomerCard
          onDone={() => {
            setShowForm(false)
            queryClient.invalidateQueries({ queryKey: ["customers"] })
          }}
        />
      )}

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div>
            <CardTitle>All customers</CardTitle>
            <CardDescription>
              {data?.length ?? 0} customers on file.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <TableToolbar search={table.search} onSearch={table.setSearch} placeholder="Search name, address, phone, email…" shown={customers.length} total={table.total}>
            <FilterSelect label="Type" value={typeFilter} onChange={setTypeFilter} options={[{ value: "RESIDENTIAL", label: "Residential" }, { value: "COMMERCIAL", label: "Commercial" }]} />
          </TableToolbar>
          <Table>
            <TableHeader>
              <TableRow>
                <SortableHead label="Name" sortKey="name" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Type" sortKey="type" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Address" sortKey="address" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Phone" sortKey="phone" sort={table.sort} onSort={table.toggleSort} />
                <TableHead>Notes</TableHead>
                <SortableHead label="Jobs" sortKey="jobs" sort={table.sort} onSort={table.toggleSort} />
              </TableRow>
            </TableHeader>
            <TableBody>
              {customers.map((c) => (
                <TableRow key={c.customer_id}>
                  <TableCell className="font-medium">
                    <Link href={`/customers/${c.customer_id}`} className="hover:underline">
                      {c.name}
                    </Link>
                    {c.email && <div className="text-xs text-muted-foreground">{c.email}</div>}
                  </TableCell>
                  <TableCell>
                    <Badge variant={c.customer_type === "COMMERCIAL" ? "default" : "secondary"}>{c.customer_type}</Badge>
                  </TableCell>
                  <TableCell>{c.address}</TableCell>
                  <TableCell>{c.primary_phone}</TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-xs">
                    {c.access_notes && <div>Access: {c.access_notes}</div>}
                    {c.hazard_notes && <div className="text-amber-600 dark:text-amber-400">⚠ {c.hazard_notes}</div>}
                  </TableCell>
                  <TableCell>{c.job_count}</TableCell>
                </TableRow>
              ))}
              {!isLoading && customers.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                    {noMatchText(table.total, "No customers yet.")}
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
