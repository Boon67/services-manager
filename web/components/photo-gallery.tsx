"use client"

/**
 * Photos for a customer, one address, one piece of equipment or one job:
 * upload (several at once, straight from a phone camera too), filter, and a
 * full-size viewer with the photo's details — when it was taken, who uploaded
 * it, the camera, GPS, and the job/equipment it belongs to.
 */

import { useEffect, useMemo, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronLeft, ChevronRight, Download, ImagePlus, MapPin, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { FilterSelect, matchesQuery } from "@/components/data-table"
import { fetchMe } from "@/components/user-menu"
import { cn } from "@/lib/utils"

export const PHOTO_CATEGORY_LABEL: Record<string, string> = {
  EQUIPMENT: "Equipment",
  MODEL_PLATE: "Model / serial plate",
  SITE: "Site / address",
  PROBLEM: "Problem found",
  COMPLETED_WORK: "Completed work",
  OTHER: "Other",
}

export interface Photo {
  photo_id: string
  customer_id: string
  location_id: string
  equipment_id: string | null
  job_id: string | null
  category: string
  caption: string | null
  taken_at: string | null
  camera: string | null
  gps_lat: string | null
  gps_lng: string | null
  width: number
  height: number
  size_bytes: number
  original_filename: string | null
  uploaded_at: string
  uploaded_by: string | null
  uploaded_by_name: string | null
  address: string
  equipment_type: string | null
  manufacturer: string | null
  model: string | null
  serial_number: string | null
  job_type: string | null
  job_created_at: string | null
}

export interface PhotoLocation {
  location_id: string
  address: string
  equipment: { equipment_id: string; equipment_type: string; manufacturer: string | null; model: string | null; serial_number?: string | null }[]
}

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background"
const equipmentLabel = (e: { equipment_type: string | null; manufacturer: string | null; model: string | null }) =>
  [e.equipment_type?.replace(/_/g, " ").toLowerCase(), [e.manufacturer, e.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ")
const dateTime = (s: string) => new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
const shownDate = (p: Photo) => p.taken_at ?? p.uploaded_at
const mb = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`)
const OFFICE = ["DISPATCHER", "OFFICE_MANAGER", "OWNER"]

async function api(url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
  return data
}

type Scope = { customerId?: string; locationId?: string; equipmentId?: string; jobId?: string }

export function PhotoGallery({ scope, locations, title = "Photos", defaultEquipmentId }: {
  scope: Scope
  /** Addresses (and their equipment) photos can be filed under — drives the upload form and filters. */
  locations: PhotoLocation[]
  title?: string
  defaultEquipmentId?: string
}) {
  const qc = useQueryClient()
  const qs = new URLSearchParams(Object.entries(scope).filter(([, v]) => v) as [string, string][]).toString()
  const key = ["photos", qs]
  const { data, error, isLoading } = useQuery<Photo[]>({ queryKey: key, queryFn: () => api(`/api/photos?${qs}`) })
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe })
  const refresh = () => qc.invalidateQueries({ queryKey: ["photos"] })

  const [uploading, setUploading] = useState(false)
  const [viewing, setViewing] = useState<number | null>(null)
  const [f, setF] = useState({ location: "", equipment: "", category: "", uploader: "", from: "", to: "", search: "" })
  const [oldestFirst, setOldestFirst] = useState(false)

  const photos = useMemo(() => {
    const list = (data ?? []).filter((p) =>
      (!f.location || p.location_id === f.location) &&
      (!f.equipment || (f.equipment === "NONE" ? !p.equipment_id : p.equipment_id === f.equipment)) &&
      (!f.category || p.category === f.category) &&
      (!f.uploader || p.uploaded_by === f.uploader) &&
      (!f.from || shownDate(p).slice(0, 10) >= f.from) &&
      (!f.to || shownDate(p).slice(0, 10) <= f.to) &&
      matchesQuery([p.caption, p.uploaded_by_name, p.job_type, p.camera, p.original_filename, p.address, p.model, p.serial_number, PHOTO_CATEGORY_LABEL[p.category]].filter(Boolean).join(" "), f.search),
    )
    return oldestFirst ? [...list].reverse() : list
  }, [data, f, oldestFirst])

  const uploaders = useMemo(() => {
    const m = new Map<string, string>()
    for (const p of data ?? []) if (p.uploaded_by) m.set(p.uploaded_by, p.uploaded_by_name ?? "Unknown")
    return [...m].map(([value, label]) => ({ value, label }))
  }, [data])
  const allEquipment = locations.flatMap((l) => l.equipment.map((e) => ({ ...e, address: l.address })))
  const filtered = Object.values(f).some(Boolean)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-medium mr-auto">{title} {data && <span className="text-muted-foreground font-normal">({data.length})</span>}</h2>
        <Button size="sm" variant={uploading ? "outline" : "default"} onClick={() => setUploading(!uploading)}>
          {uploading ? "Close" : <><ImagePlus className="h-4 w-4" /> Add photos</>}
        </Button>
      </div>

      {uploading && (
        <UploadForm
          locations={locations}
          scope={scope}
          defaultEquipmentId={defaultEquipmentId}
          onUploaded={refresh}
        />
      )}

      {(data?.length ?? 0) > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <input type="search" placeholder="Search captions, model, tech…" aria-label="Search photos" className={`${inputClass} w-56`}
            value={f.search} onChange={(e) => setF({ ...f, search: e.target.value })} />
          {locations.length > 1 && !scope.locationId && !scope.equipmentId && (
            <FilterSelect label="Address" value={f.location} onChange={(v) => setF({ ...f, location: v, equipment: "" })}
              options={locations.map((l) => ({ value: l.location_id, label: l.address }))} />
          )}
          {!scope.equipmentId && allEquipment.length > 0 && (
            <FilterSelect label="Equipment" value={f.equipment} onChange={(v) => setF({ ...f, equipment: v })}
              options={[{ value: "NONE", label: "Not tied to equipment" },
                ...allEquipment.filter((e) => !f.location || locations.find((l) => l.location_id === f.location)?.equipment.includes(e))
                  .map((e) => ({ value: e.equipment_id, label: equipmentLabel(e) }))]} />
          )}
          <FilterSelect label="Type" value={f.category} onChange={(v) => setF({ ...f, category: v })}
            options={Object.entries(PHOTO_CATEGORY_LABEL).map(([value, label]) => ({ value, label }))} />
          {uploaders.length > 1 && <FilterSelect label="Taken by" value={f.uploader} onChange={(v) => setF({ ...f, uploader: v })} options={uploaders} />}
          <input type="date" className={inputClass} aria-label="From date" title="From date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
          <input type="date" className={inputClass} aria-label="To date" title="To date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
          <select className={inputClass} aria-label="Order" value={oldestFirst ? "old" : "new"} onChange={(e) => setOldestFirst(e.target.value === "old")}>
            <option value="new">Newest first</option>
            <option value="old">Oldest first</option>
          </select>
          {filtered && <Button size="sm" variant="ghost" onClick={() => setF({ location: "", equipment: "", category: "", uploader: "", from: "", to: "", search: "" })}>Clear</Button>}
          <span className="text-xs text-muted-foreground ml-auto">{photos.length === data?.length ? `${photos.length} photos` : `${photos.length} of ${data?.length}`}</span>
        </div>
      )}

      {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
      {isLoading && <p className="text-sm text-muted-foreground">Loading photos…</p>}
      {!isLoading && data?.length === 0 && <p className="text-sm text-muted-foreground">No photos yet. Technicians can add them from the job screen in the app, or click <b>Add photos</b>.</p>}
      {!isLoading && (data?.length ?? 0) > 0 && photos.length === 0 && <p className="text-sm text-muted-foreground">No photos match these filters.</p>}

      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
        {photos.map((p, i) => (
          <button key={p.photo_id} type="button" onClick={() => setViewing(i)}
            className="group text-left rounded-md border overflow-hidden bg-muted/30 hover:ring-2 hover:ring-primary focus-visible:ring-2 focus-visible:ring-primary outline-none">
            <div className="aspect-[4/3] bg-muted overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/photos/${p.photo_id}/file?size=thumb`} alt={p.caption ?? PHOTO_CATEGORY_LABEL[p.category]} loading="lazy"
                className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform" />
            </div>
            <div className="p-2 space-y-0.5">
              <div className="flex items-center gap-1">
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{PHOTO_CATEGORY_LABEL[p.category]}</Badge>
                {p.gps_lat && <MapPin className="h-3 w-3 text-muted-foreground" aria-label="Has location" />}
              </div>
              {p.caption && <div className="text-xs truncate">{p.caption}</div>}
              <div className="text-[11px] text-muted-foreground truncate">{new Date(shownDate(p)).toLocaleDateString()} · {p.uploaded_by_name ?? "Unknown"}</div>
              {p.equipment_id && !scope.equipmentId && <div className="text-[11px] text-muted-foreground truncate">{equipmentLabel(p)}</div>}
            </div>
          </button>
        ))}
      </div>

      {viewing !== null && photos[viewing] && (
        <PhotoViewer
          photo={photos[viewing]}
          index={viewing}
          count={photos.length}
          onNav={(d) => setViewing((viewing + d + photos.length) % photos.length)}
          onClose={() => setViewing(null)}
          equipmentOptions={locations.find((l) => l.location_id === photos[viewing].location_id)?.equipment ?? []}
          canModify={!!me && (OFFICE.includes(me.role) || (photos[viewing].uploaded_by === me.userId && Date.now() - new Date(photos[viewing].uploaded_at).getTime() < 86_400_000))}
          onChanged={refresh}
          onDeleted={() => { setViewing(null); refresh() }}
        />
      )}
    </div>
  )
}

function UploadForm({ locations, scope, defaultEquipmentId, onUploaded }: {
  locations: PhotoLocation[]; scope: Scope; defaultEquipmentId?: string; onUploaded: () => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const initialLoc = scope.locationId ?? locations.find((l) => l.equipment.some((e) => e.equipment_id === (scope.equipmentId ?? defaultEquipmentId)))?.location_id ?? (locations.length === 1 ? locations[0].location_id : "")
  const [locationId, setLocationId] = useState(initialLoc)
  const [equipmentId, setEquipmentId] = useState(scope.equipmentId ?? defaultEquipmentId ?? "")
  const [category, setCategory] = useState(scope.equipmentId || defaultEquipmentId ? "EQUIPMENT" : "SITE")
  const [caption, setCaption] = useState("")
  const [files, setFiles] = useState<File[]>([])
  const [progress, setProgress] = useState<{ done: number; failed: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const equipment = locations.find((l) => l.location_id === locationId)?.equipment ?? []

  async function upload() {
    setBusy(true)
    setProgress({ done: 0, failed: [] })
    const failed: string[] = []
    // One request per photo keeps each upload small and lets the rest continue if one fails.
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      const fd = new FormData()
      fd.append("file", file)
      fd.append("locationId", locationId)
      if (equipmentId) fd.append("equipmentId", equipmentId)
      if (scope.jobId) fd.append("jobId", scope.jobId)
      fd.append("category", category)
      if (caption.trim()) fd.append("caption", caption.trim())
      if (file.lastModified) fd.append("takenAt", new Date(file.lastModified).toISOString())
      try {
        const res = await fetch("/api/photos", { method: "POST", body: fd })
        if (!res.ok) failed.push(`${file.name}: ${(await res.json().catch(() => ({}))).error ?? res.status}`)
      } catch (e) {
        failed.push(`${file.name}: ${(e as Error).message}`)
      }
      setProgress({ done: i + 1, failed: [...failed] })
    }
    setBusy(false)
    onUploaded()
    if (!failed.length) {
      setFiles([])
      setCaption("")
      if (fileRef.current) fileRef.current.value = ""
    } else {
      setFiles(files.filter((fl) => failed.some((m) => m.startsWith(`${fl.name}:`))))
    }
  }

  return (
    <div className="border rounded-md p-4 space-y-3 bg-muted/20">
      <div className="grid gap-3 sm:grid-cols-3">
        {!scope.locationId && !scope.equipmentId && (
          <label className="text-sm space-y-1">
            <span className="text-muted-foreground">Address *</span>
            <select className={`${inputClass} w-full`} value={locationId} onChange={(e) => { setLocationId(e.target.value); setEquipmentId("") }}>
              <option value="">Choose address…</option>
              {locations.map((l) => <option key={l.location_id} value={l.location_id}>{l.address}</option>)}
            </select>
          </label>
        )}
        {!scope.equipmentId && (
          <label className="text-sm space-y-1">
            <span className="text-muted-foreground">Equipment</span>
            <select className={`${inputClass} w-full`} value={equipmentId} disabled={!locationId} onChange={(e) => setEquipmentId(e.target.value)}>
              <option value="">None — the address/site</option>
              {equipment.map((e) => <option key={e.equipment_id} value={e.equipment_id}>{equipmentLabel(e)}</option>)}
            </select>
          </label>
        )}
        <label className="text-sm space-y-1">
          <span className="text-muted-foreground">Type</span>
          <select className={`${inputClass} w-full`} value={category} onChange={(e) => setCategory(e.target.value)}>
            {Object.entries(PHOTO_CATEGORY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>
      <label className="text-sm space-y-1 block">
        <span className="text-muted-foreground">Caption (optional, applies to all selected)</span>
        <input className={`${inputClass} w-full`} maxLength={500} value={caption} onChange={(e) => setCaption(e.target.value)}
          placeholder="e.g. Condenser data plate, rust on cabinet base" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <input ref={fileRef} type="file" accept="image/*" multiple aria-label="Photos"
          className="text-sm file:mr-3 file:border file:rounded-md file:px-3 file:py-1.5 file:bg-background file:text-sm"
          onChange={(e) => { setFiles([...(e.target.files ?? [])]); setProgress(null) }} />
        <Button size="sm" disabled={busy || !files.length || !locationId} onClick={upload}>
          {busy ? `Uploading ${progress?.done ?? 0}/${files.length}…` : `Upload ${files.length || ""} ${files.length === 1 ? "photo" : "photos"}`}
        </Button>
        {!locationId && files.length > 0 && <span className="text-xs text-destructive">Choose the address first.</span>}
      </div>
      {progress && !busy && (
        <p className={cn("text-sm", progress.failed.length ? "text-destructive" : "text-green-600")}>
          {progress.done - progress.failed.length} uploaded.{progress.failed.length > 0 && <> {progress.failed.length} failed:</>}
        </p>
      )}
      {progress?.failed.map((m) => <p key={m} className="text-xs text-destructive">{m}</p>)}
      <p className="text-xs text-muted-foreground">
        Up to 25 MB each. The date taken, camera and location are read from the photo when available.
      </p>
    </div>
  )
}

function PhotoViewer({ photo: p, index, count, onNav, onClose, equipmentOptions, canModify, onChanged, onDeleted }: {
  photo: Photo; index: number; count: number; onNav: (delta: number) => void; onClose: () => void
  equipmentOptions: PhotoLocation["equipment"]; canModify: boolean; onChanged: () => void; onDeleted: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [d, setD] = useState({ caption: p.caption ?? "", category: p.category, equipmentId: p.equipment_id ?? "" })
  useEffect(() => { setEditing(false); setD({ caption: p.caption ?? "", category: p.category, equipmentId: p.equipment_id ?? "" }) }, [p])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "SELECT") return
      if (e.key === "Escape") onClose()
      if (e.key === "ArrowRight") onNav(1)
      if (e.key === "ArrowLeft") onNav(-1)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose, onNav])

  const save = useMutation({
    mutationFn: () => api(`/api/photos/${p.photo_id}`, "PATCH", { caption: d.caption, category: d.category, equipmentId: d.equipmentId || null }),
    onSuccess: () => { setEditing(false); onChanged() },
  })
  const remove = useMutation({ mutationFn: () => api(`/api/photos/${p.photo_id}`, "DELETE"), onSuccess: onDeleted })

  const rows: [string, React.ReactNode][] = [
    ["Taken", p.taken_at ? dateTime(p.taken_at) : <span className="text-muted-foreground">Unknown (no camera date)</span>],
    ["Uploaded", `${dateTime(p.uploaded_at)} by ${p.uploaded_by_name ?? "unknown"}`],
    ["Address", p.address],
    ["Equipment", p.equipment_id ? <>{equipmentLabel(p)}{p.serial_number && <span className="text-muted-foreground"> · S/N {p.serial_number}</span>}</> : "—"],
    ["Job", p.job_type ? `${p.job_type}${p.job_created_at ? ` (${new Date(p.job_created_at).toLocaleDateString()})` : ""}` : "—"],
    ["Camera", p.camera ?? "—"],
    ["Location", p.gps_lat && p.gps_lng ? (
      <a className="underline" target="_blank" rel="noopener noreferrer"
        href={`https://www.openstreetmap.org/?mlat=${p.gps_lat}&mlon=${p.gps_lng}#map=18/${p.gps_lat}/${p.gps_lng}`}>
        {Number(p.gps_lat).toFixed(5)}, {Number(p.gps_lng).toFixed(5)}
      </a>) : "—"],
    ["File", `${p.width} × ${p.height} · ${mb(p.size_bytes)}${p.original_filename ? ` · ${p.original_filename}` : ""}`],
  ]

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-stretch" role="dialog" aria-modal="true" aria-label="Photo viewer" onClick={onClose}>
      <div className="flex-1 flex items-center justify-center relative min-w-0" onClick={(e) => e.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/photos/${p.photo_id}/file`} alt={p.caption ?? ""} className="max-h-full max-w-full object-contain p-4" />
        {count > 1 && (
          <>
            <button type="button" aria-label="Previous photo" className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white hover:bg-black/70" onClick={() => onNav(-1)}><ChevronLeft /></button>
            <button type="button" aria-label="Next photo" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white hover:bg-black/70" onClick={() => onNav(1)}><ChevronRight /></button>
          </>
        )}
        <span className="absolute bottom-3 left-1/2 -translate-x-1/2 text-xs text-white/80">{index + 1} / {count}</span>
      </div>
      <aside className="w-80 shrink-0 bg-background p-4 overflow-y-auto space-y-4 text-sm" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <Badge>{PHOTO_CATEGORY_LABEL[p.category]}</Badge>
          <button type="button" aria-label="Close" onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="h-5 w-5" /></button>
        </div>
        {editing ? (
          <div className="space-y-2">
            <select className={`${inputClass} w-full`} aria-label="Type" value={d.category} onChange={(e) => setD({ ...d, category: e.target.value })}>
              {Object.entries(PHOTO_CATEGORY_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <select className={`${inputClass} w-full`} aria-label="Equipment" value={d.equipmentId} onChange={(e) => setD({ ...d, equipmentId: e.target.value })}>
              <option value="">No equipment — the address/site</option>
              {equipmentOptions.map((e) => <option key={e.equipment_id} value={e.equipment_id}>{equipmentLabel(e)}</option>)}
            </select>
            <textarea className="border rounded-md p-2 text-sm bg-background w-full min-h-20" maxLength={500} aria-label="Caption"
              placeholder="Caption" value={d.caption} onChange={(e) => setD({ ...d, caption: e.target.value })} />
            <div className="flex gap-2">
              <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save"}</Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
            </div>
            {save.error && <p className="text-xs text-destructive">{(save.error as Error).message}</p>}
          </div>
        ) : (
          p.caption ? <p className="whitespace-pre-line">{p.caption}</p> : <p className="text-muted-foreground">No caption.</p>
        )}
        <dl className="space-y-2">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs uppercase text-muted-foreground">{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap gap-2 pt-2 border-t">
          <Button size="sm" variant="outline" asChild>
            <a href={`/api/photos/${p.photo_id}/file?download=1`}><Download className="h-4 w-4" /> Download</a>
          </Button>
          {canModify && !editing && <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Edit</Button>}
          {canModify && (
            <Button size="sm" variant="ghost" className="text-destructive" disabled={remove.isPending}
              onClick={() => confirm("Delete this photo? It stays in earlier backups but is removed from the app.") && remove.mutate()}>
              <Trash2 className="h-4 w-4" /> Delete
            </Button>
          )}
        </div>
        {remove.error && <p className="text-xs text-destructive">{(remove.error as Error).message}</p>}
      </aside>
    </div>
  )
}
