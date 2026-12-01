"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { fetchMe } from "@/components/user-menu"
import { HelpLink } from "@/components/help-link"

export const dynamic = "force-dynamic"

interface PriceBookItem {
  price_book_item_id: string
  name: string
  description: string | null
  item_type: string
  unit_price: string
  taxable: boolean
  is_active: boolean
}

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background w-full"
const TYPES = [["LABOR", "Labor"], ["PART", "Part"], ["FLAT_RATE", "Flat rate"]] as const

async function send(url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? "Request failed")
  return data
}

const currency = (n: number | string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(n))

type Draft = { name: string; description: string; itemType: string; unitPrice: string; taxable: boolean }
const blank: Draft = { name: "", description: "", itemType: "PART", unitPrice: "", taxable: true }

function ItemForm({ initial, submitLabel, onSubmit, onCancel, pending, error }: {
  initial: Draft; submitLabel: string; onSubmit: (d: Draft) => void; onCancel?: () => void; pending: boolean; error: Error | null
}) {
  const [d, setD] = useState(initial)
  return (
    <form className="grid grid-cols-2 md:grid-cols-6 gap-2 items-end" onSubmit={(e) => { e.preventDefault(); onSubmit(d) }}>
      <input className={`${inputClass} md:col-span-2`} placeholder="Name (e.g. Capacitor 45/5 MFD)" required value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
      <input className={`${inputClass} md:col-span-2`} placeholder="Description (optional)" value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} />
      <select className={inputClass} aria-label="Type" value={d.itemType} onChange={(e) => setD({ ...d, itemType: e.target.value })}>
        {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <input className={inputClass} type="number" min={0} step="0.01" placeholder="Price" required value={d.unitPrice} onChange={(e) => setD({ ...d, unitPrice: e.target.value })} />
      <label className="flex items-center gap-2 text-sm md:col-span-2">
        <input type="checkbox" checked={d.taxable} onChange={(e) => setD({ ...d, taxable: e.target.checked })} /> Taxable
      </label>
      <div className="flex gap-2 md:col-span-4">
        <Button size="sm" type="submit" disabled={pending || !d.name.trim() || d.unitPrice === ""}>{submitLabel}</Button>
        {onCancel && <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}
        {error && <span className="text-xs text-destructive self-center">{error.message}</span>}
      </div>
    </form>
  )
}

export default function PriceBookPage() {
  const qc = useQueryClient()
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe })
  const canEdit = me?.role === "OWNER" || me?.role === "OFFICE_MANAGER"
  const [showInactive, setShowInactive] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [formKey, setFormKey] = useState(0)

  const { data, error, isLoading } = useQuery({
    queryKey: ["pricebook", canEdit && showInactive],
    queryFn: () => send(canEdit && showInactive ? "/api/pricebook?all=1" : "/api/pricebook") as Promise<PriceBookItem[]>,
    enabled: !!me,
  })
  const refresh = () => qc.invalidateQueries({ queryKey: ["pricebook"] })

  const create = useMutation({
    mutationFn: (d: Draft) => send("/api/pricebook", "POST", { ...d, unitPrice: Number(d.unitPrice) }),
    onSuccess: () => { setFormKey((k) => k + 1); refresh() },
  })
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) => send(`/api/pricebook/${id}`, "PATCH", patch),
    onSuccess: () => { setEditing(null); refresh() },
  })

  return (
    <main className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Price Book</h1>
          <p className="text-sm text-muted-foreground">Parts, labor and flat-rate services technicians add to work orders.</p>
        </div>
        <HelpLink slug="price-book" />
      </div>

      {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}

      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle>Add item</CardTitle>
            <CardDescription>Price changes only affect new work orders and invoices.</CardDescription>
          </CardHeader>
          <CardContent>
            <ItemForm key={formKey} initial={blank} submitLabel="Add item" onSubmit={(d) => create.mutate(d)} pending={create.isPending} error={create.error as Error | null} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            Bill codes and parts
            {canEdit && (
              <label className="flex items-center gap-2 text-sm font-normal">
                <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show retired
              </label>
            )}
          </CardTitle>
          <CardDescription>{data?.filter((i) => i.is_active).length ?? 0} active items.</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Price</TableHead>
                <TableHead>Taxable</TableHead>
                {canEdit && <TableHead />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data ?? []).map((item) =>
                editing === item.price_book_item_id ? (
                  <TableRow key={item.price_book_item_id}>
                    <TableCell colSpan={5}>
                      <ItemForm
                        initial={{ name: item.name, description: item.description ?? "", itemType: item.item_type, unitPrice: String(Number(item.unit_price)), taxable: item.taxable }}
                        submitLabel="Save"
                        onSubmit={(d) => update.mutate({ id: item.price_book_item_id, patch: { ...d, unitPrice: Number(d.unitPrice) } })}
                        onCancel={() => setEditing(null)}
                        pending={update.isPending}
                        error={update.error as Error | null}
                      />
                    </TableCell>
                  </TableRow>
                ) : (
                  <TableRow key={item.price_book_item_id} className={item.is_active ? "" : "opacity-50"}>
                    <TableCell>
                      <div className="font-medium">{item.name}</div>
                      <div className="text-xs text-muted-foreground">{item.description}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{TYPES.find(([v]) => v === item.item_type)?.[1] ?? item.item_type}</Badge>
                      {!item.is_active && <Badge variant="outline" className="ml-1">Retired</Badge>}
                    </TableCell>
                    <TableCell className="font-medium">{currency(item.unit_price)}</TableCell>
                    <TableCell>{item.taxable ? "Yes" : "No"}</TableCell>
                    {canEdit && (
                      <TableCell className="text-right space-x-2 whitespace-nowrap">
                        <Button size="sm" variant="ghost" onClick={() => setEditing(item.price_book_item_id)}>Edit</Button>
                        <Button size="sm" variant="ghost" disabled={update.isPending}
                          onClick={() => update.mutate({ id: item.price_book_item_id, patch: { isActive: !item.is_active } })}>
                          {item.is_active ? "Retire" : "Restore"}
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                ),
              )}
              {!isLoading && (data?.length ?? 0) === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                    No price book items yet.{canEdit ? " Add your first one above." : ""}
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
