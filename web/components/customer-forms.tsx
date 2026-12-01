"use client"

import { useState } from "react"
import { useMutation } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background w-full"

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? "Request failed")
  return data
}

function F({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block space-y-1 ${className}`}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

const pretty = (v: string) => v.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())

export function EditCustomerForm({ customer, onDone, onCancel }: {
  customer: { customer_id: string; name: string; customer_type: string; primary_phone: string | null; email: string | null }
  onDone: () => void
  onCancel: () => void
}) {
  const [f, setF] = useState({
    name: customer.name, customerType: customer.customer_type,
    primaryPhone: customer.primary_phone ?? "", email: customer.email ?? "",
  })
  const save = useMutation({ mutationFn: () => send(`/api/customers/${customer.customer_id}`, "PATCH", f), onSuccess: onDone })
  return (
    <form className="grid grid-cols-1 md:grid-cols-5 gap-2 items-end" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <F label="Name" className="md:col-span-2"><input className={inputClass} required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></F>
      <F label="Type">
        <select className={inputClass} value={f.customerType} onChange={(e) => setF({ ...f, customerType: e.target.value })}>
          <option value="RESIDENTIAL">Residential</option>
          <option value="COMMERCIAL">Commercial</option>
        </select>
      </F>
      <F label="Phone"><input className={inputClass} value={f.primaryPhone} onChange={(e) => setF({ ...f, primaryPhone: e.target.value })} /></F>
      <F label="Email"><input className={inputClass} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></F>
      <div className="flex gap-2 md:col-span-5">
        <Button size="sm" type="submit" disabled={save.isPending}>Save</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        {save.error && <span className="text-xs text-destructive self-center">{(save.error as Error).message}</span>}
      </div>
    </form>
  )
}

export function AddLocationForm({ customerId, onDone, onCancel }: { customerId: string; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState({ address: "", accessNotes: "", hazardNotes: "" })
  const save = useMutation({ mutationFn: () => send(`/api/customers/${customerId}/locations`, "POST", f), onSuccess: onDone })
  return (
    <form className="grid grid-cols-1 md:grid-cols-3 gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <F label="Address" className="md:col-span-3"><input className={inputClass} required autoFocus value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></F>
      <F label="Access notes (gate code, pets…)"><input className={inputClass} value={f.accessNotes} onChange={(e) => setF({ ...f, accessNotes: e.target.value })} /></F>
      <F label="Hazard notes" className="md:col-span-2"><input className={inputClass} value={f.hazardNotes} onChange={(e) => setF({ ...f, hazardNotes: e.target.value })} /></F>
      <div className="flex gap-2 md:col-span-3">
        <Button size="sm" type="submit" disabled={save.isPending || !f.address.trim()}>Add location</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        {save.error && <span className="text-xs text-destructive self-center">{(save.error as Error).message}</span>}
      </div>
    </form>
  )
}

const TYPES = ["AC_UNIT", "FURNACE", "HEAT_PUMP", "BOILER", "MINI_SPLIT", "THERMOSTAT", "AIR_HANDLER", "ROOFTOP_UNIT", "IAQ_SYSTEM", "OTHER"]
const REFRIGERANTS = ["R-22", "R-410A", "R-454B", "R-32", "NONE", "OTHER"]
const SITE = ["ATTIC", "BASEMENT", "CLOSET", "CRAWLSPACE", "GARAGE", "ROOFTOP", "OUTDOOR", "UTILITY_ROOM", "OTHER"]

export interface EquipmentValues {
  equipment_id?: string
  equipment_type?: string | null; manufacturer?: string | null; model?: string | null; serial_number?: string | null
  tonnage?: number | string | null; seer_afue_rating?: number | string | null; refrigerant_type?: string | null
  install_date?: string | null; warranty_expires?: string | null; location_on_site?: string | null
  condition?: string | null; recommend_replacement?: boolean; replacement_reason?: string | null; notes?: string | null
}

const d = (v: string | null | undefined) => (v ? String(v).slice(0, 10) : "")

/** Add (locationId) or edit (initial.equipment_id) a piece of equipment. */
export function EquipmentForm({ locationId, initial, onDone, onCancel }: {
  locationId?: string
  initial?: EquipmentValues
  onDone: () => void
  onCancel: () => void
}) {
  const [f, setF] = useState({
    equipmentType: initial?.equipment_type ?? "AC_UNIT",
    manufacturer: initial?.manufacturer ?? "", model: initial?.model ?? "", serialNumber: initial?.serial_number ?? "",
    tonnage: initial?.tonnage?.toString() ?? "", seerAfueRating: initial?.seer_afue_rating?.toString() ?? "",
    refrigerantType: initial?.refrigerant_type ?? "", installDate: d(initial?.install_date), warrantyExpires: d(initial?.warranty_expires),
    locationOnSite: initial?.location_on_site ?? "", condition: initial?.condition ?? "GREEN",
    recommendReplacement: initial?.recommend_replacement ?? false, replacementReason: initial?.replacement_reason ?? "",
    notes: initial?.notes ?? "",
  })
  const editing = !!initial?.equipment_id
  const save = useMutation({
    mutationFn: () => (editing ? send(`/api/equipment/${initial!.equipment_id}`, "PATCH", f) : send("/api/equipment", "POST", { ...f, locationId })),
    onSuccess: onDone,
  })
  const retire = useMutation({
    mutationFn: () => send(`/api/equipment/${initial!.equipment_id}`, "PATCH", { isActive: false }),
    onSuccess: onDone,
  })
  const t = (k: keyof typeof f) => ({
    value: f[k] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value }),
  })
  const sel = (k: keyof typeof f, opts: string[], blank = true) => (
    <select className={inputClass} {...t(k)}>
      {blank && <option value="">—</option>}
      {opts.map((o) => <option key={o} value={o}>{o.startsWith("R-") ? o : pretty(o)}</option>)}
    </select>
  )

  return (
    <form className="grid grid-cols-2 md:grid-cols-6 gap-2 border rounded-md p-3 bg-muted/30" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <F label="Type">{sel("equipmentType", TYPES, false)}</F>
      <F label="Manufacturer"><input className={inputClass} {...t("manufacturer")} /></F>
      <F label="Model"><input className={inputClass} {...t("model")} /></F>
      <F label="Serial #"><input className={inputClass} {...t("serialNumber")} /></F>
      <F label="Tons"><input className={inputClass} type="number" step="0.5" min={0} {...t("tonnage")} /></F>
      <F label="SEER / AFUE"><input className={inputClass} type="number" step="0.1" min={0} {...t("seerAfueRating")} /></F>
      <F label="Refrigerant">{sel("refrigerantType", REFRIGERANTS)}</F>
      <F label="Where on site">{sel("locationOnSite", SITE)}</F>
      <F label="Installed"><input className={inputClass} type="date" {...t("installDate")} /></F>
      <F label="Warranty until"><input className={inputClass} type="date" {...t("warrantyExpires")} /></F>
      <F label="Condition">
        <select className={inputClass} {...t("condition")}>
          <option value="GREEN">Good</option>
          <option value="YELLOW">Watch</option>
          <option value="RED">Poor</option>
        </select>
      </F>
      <label className="flex items-center gap-2 text-sm self-end h-9">
        <input type="checkbox" checked={f.recommendReplacement} onChange={(e) => setF({ ...f, recommendReplacement: e.target.checked })} />
        Recommend replacement
      </label>
      {f.recommendReplacement && (
        <F label="Why replace?" className="col-span-2 md:col-span-3"><input className={inputClass} {...t("replacementReason")} /></F>
      )}
      <F label="Notes" className="col-span-2 md:col-span-3"><input className={inputClass} {...t("notes")} /></F>
      <div className="flex gap-2 col-span-2 md:col-span-6">
        <Button size="sm" type="submit" disabled={save.isPending}>{editing ? "Save" : "Add equipment"}</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        {editing && (
          <Button size="sm" type="button" variant="outline" className="ml-auto" disabled={retire.isPending}
            onClick={() => confirm("Retire this unit? Use this when it's been replaced or removed. Its service history is kept.") && retire.mutate()}>
            Retire unit
          </Button>
        )}
        {(save.error || retire.error) && <span className="text-xs text-destructive self-center">{((save.error || retire.error) as Error).message}</span>}
      </div>
    </form>
  )
}
