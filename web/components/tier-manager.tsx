"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"

interface TierRow {
  tier_id: string
  name: string
  visits_per_year: number
  discount_pct: string
  annual_price: string
  includes_diagnostic: boolean
  includes_no_overtime: boolean
  priority_scheduling: boolean
  display_order: number
  is_active: boolean
}

type Draft = {
  name: string; visitsPerYear: string; discountPct: string; annualPrice: string; displayOrder: string
  includesDiagnostic: boolean; includesNoOvertime: boolean; prioritySchedule: boolean
}

const blank: Draft = { name: "", visitsPerYear: "2", discountPct: "10", annualPrice: "", displayOrder: "0", includesDiagnostic: false, includesNoOvertime: false, prioritySchedule: true }
const inputClass = "border rounded-md h-9 px-2 text-sm bg-background w-full"

async function send(url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? "Request failed")
  return data
}

const toPayload = (d: Draft) => ({
  ...d,
  visitsPerYear: Number(d.visitsPerYear), discountPct: Number(d.discountPct),
  annualPrice: Number(d.annualPrice), displayOrder: Number(d.displayOrder),
})

function TierForm({ initial, label, onSubmit, onCancel, pending, error }: {
  initial: Draft; label: string; onSubmit: (d: Draft) => void; onCancel: () => void; pending: boolean; error: Error | null
}) {
  const [d, setD] = useState(initial)
  const n = (k: keyof Draft, ph: string, extra: Record<string, unknown> = {}) => (
    <label className="block space-y-1">
      <span className="text-xs text-muted-foreground">{ph}</span>
      <input className={inputClass} type="number" required value={d[k] as string} onChange={(e) => setD({ ...d, [k]: e.target.value })} {...extra} />
    </label>
  )
  const c = (k: keyof Draft, l: string) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={d[k] as boolean} onChange={(e) => setD({ ...d, [k]: e.target.checked })} /> {l}
    </label>
  )
  return (
    <form className="grid grid-cols-2 md:grid-cols-5 gap-2 items-end border rounded-md p-3" onSubmit={(e) => { e.preventDefault(); onSubmit(d) }}>
      <label className="block space-y-1">
        <span className="text-xs text-muted-foreground">Tier name</span>
        <input className={inputClass} required value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
      </label>
      {n("annualPrice", "Annual price $", { min: 0, step: "0.01" })}
      {n("visitsPerYear", "Visits / year", { min: 0, max: 12 })}
      {n("discountPct", "Parts discount %", { min: 0, max: 100, step: "0.5" })}
      {n("displayOrder", "Sort order", { min: 0, max: 100 })}
      <div className="flex flex-wrap gap-4 col-span-2 md:col-span-5">
        {c("includesDiagnostic", "Free diagnostic")}
        {c("includesNoOvertime", "No overtime charges")}
        {c("prioritySchedule", "Priority scheduling")}
      </div>
      <div className="flex gap-2 col-span-2 md:col-span-5">
        <Button size="sm" type="submit" disabled={pending}>{label}</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        {error && <span className="text-xs text-destructive self-center">{error.message}</span>}
      </div>
    </form>
  )
}

/** Create, edit and retire agreement tiers. Office manager / owner. */
export function TierManager() {
  const qc = useQueryClient()
  const [editing, setEditing] = useState<string | "new" | null>(null)
  const { data } = useQuery<TierRow[]>({ queryKey: ["agreement-tiers", "all"], queryFn: () => send("/api/agreement-tiers?all=1") })
  const done = () => {
    setEditing(null)
    qc.invalidateQueries({ queryKey: ["agreement-tiers"] })
  }
  const create = useMutation({ mutationFn: (d: Draft) => send("/api/agreement-tiers", "POST", toPayload(d)), onSuccess: done })
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) => send(`/api/agreement-tiers/${id}`, "PATCH", patch),
    onSuccess: done,
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Program tiers</CardTitle>
        <CardDescription>Changes apply to agreements sold from now on. Retiring a tier hides it for new sales; existing agreements keep running.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {(data ?? []).map((t) =>
          editing === t.tier_id ? (
            <TierForm key={t.tier_id} label="Save"
              initial={{
                name: t.name, visitsPerYear: String(t.visits_per_year), discountPct: String(Number(t.discount_pct)),
                annualPrice: String(Number(t.annual_price)), displayOrder: String(t.display_order),
                includesDiagnostic: t.includes_diagnostic, includesNoOvertime: t.includes_no_overtime, prioritySchedule: t.priority_scheduling,
              }}
              onSubmit={(d) => update.mutate({ id: t.tier_id, patch: toPayload(d) })}
              onCancel={() => setEditing(null)} pending={update.isPending} error={update.error as Error | null} />
          ) : (
            <div key={t.tier_id} className={`flex items-center gap-3 text-sm ${t.is_active ? "" : "opacity-50"}`}>
              <span className="font-medium w-28">{t.name}</span>
              <span>${Number(t.annual_price).toFixed(2)}/yr · {t.visits_per_year} visits · {Number(t.discount_pct)}% off parts</span>
              {!t.is_active && <Badge variant="outline">Retired</Badge>}
              <span className="ml-auto space-x-1">
                <Button size="sm" variant="ghost" onClick={() => setEditing(t.tier_id)}>Edit</Button>
                <Button size="sm" variant="ghost" disabled={update.isPending}
                  onClick={() => update.mutate({ id: t.tier_id, patch: { isActive: !t.is_active } })}>
                  {t.is_active ? "Retire" : "Restore"}
                </Button>
              </span>
            </div>
          ),
        )}
        {(data?.length ?? 0) === 0 && <p className="text-sm text-muted-foreground">No tiers yet. Add your first program tier.</p>}
        {editing === "new" ? (
          <TierForm initial={blank} label="Add tier" onSubmit={(d) => create.mutate(d)} onCancel={() => setEditing(null)}
            pending={create.isPending} error={create.error as Error | null} />
        ) : (
          <Button size="sm" variant="outline" onClick={() => setEditing("new")}>Add tier</Button>
        )}
      </CardContent>
    </Card>
  )
}
