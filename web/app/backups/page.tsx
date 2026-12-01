"use client"

import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Download, Trash2 } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FilterSelect, SortableHead, TableToolbar, noMatchText, useTableControls } from "@/components/data-table"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { fetchMe } from "@/components/user-menu"
import { HelpLink } from "@/components/help-link"
import { OffsiteCard } from "@/components/offsite-card"

export const dynamic = "force-dynamic"

type Frequency = "EVERY_6_HOURS" | "EVERY_12_HOURS" | "DAILY" | "WEEKLY"
interface Schedule {
  enabled: boolean; frequency: Frequency; timeOfDay: string; dayOfWeek: number; keepCount: number
  lastRunAt: string | null; lastStatus: "OK" | "FAILED" | null; lastError: string | null
}
interface BackupRow {
  backup_id: string; filename: string; size_bytes: string | null; kind: string; status: "OK" | "FAILED"
  error: string | null; created_by_name: string | null; created_at: string; photo_count: number | null
  offsite_at: string | null
}
interface BackupsResponse {
  backups: BackupRow[]; schedule: Schedule; nextRunAt: string | null; folder: string
  disk: { usedByBackupsBytes: number; freeBytes: number | null; totalBytes: number | null }
}

const FREQUENCIES: [Frequency, string][] = [
  ["DAILY", "Every day"], ["WEEKLY", "Every week"], ["EVERY_12_HOURS", "Every 12 hours"], ["EVERY_6_HOURS", "Every 6 hours"],
]
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const KIND_LABEL: Record<string, string> = {
  SCHEDULED: "Scheduled", MANUAL: "Manual", PRE_UPDATE: "Before update", PRE_RESTORE: "Before restore", IMPORTED: "Imported",
}
const inputClass = "border rounded-md h-9 px-2 text-sm bg-background"

function bytes(n: number | string | null | undefined): string {
  const v = Number(n ?? 0)
  if (v >= 1e9) return `${(v / 1e9).toFixed(1)} GB`
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)} MB`
  return `${Math.max(1, Math.round(v / 1e3))} KB`
}
const when = (s: string | null) => (s ? new Date(s).toLocaleString() : "—")

async function send(url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? "Request failed")
  return data
}

function ScheduleCard({ data, onSaved }: { data: BackupsResponse; onSaved: () => void }) {
  const [f, setF] = useState(data.schedule)
  const [saved, setSaved] = useState(false)
  useEffect(() => setF(data.schedule), [data.schedule])
  const dirty = (["enabled", "frequency", "timeOfDay", "dayOfWeek", "keepCount"] as const).some((k) => f[k] !== data.schedule[k])

  const save = useMutation({
    mutationFn: () => send("/api/backups/schedule", "PATCH", {
      enabled: f.enabled, frequency: f.frequency, timeOfDay: f.timeOfDay, dayOfWeek: f.dayOfWeek, keepCount: f.keepCount,
    }),
    onSuccess: () => { setSaved(true); setTimeout(() => setSaved(false), 3000); onSaved() },
  })
  const s = data.schedule

  return (
    <Card>
      <CardHeader>
        <CardTitle>Schedule</CardTitle>
        <CardDescription>Automatic backups run in your company time zone, even if nobody has the app open.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
          <label className="flex items-center gap-2 text-sm h-9">
            <input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} />
            Automatic backups on
          </label>
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">How often</span>
            <select className={inputClass} value={f.frequency} disabled={!f.enabled} onChange={(e) => setF({ ...f, frequency: e.target.value as Frequency })}>
              {FREQUENCIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          {f.frequency === "WEEKLY" && (
            <label className="space-y-1">
              <span className="block text-xs text-muted-foreground">On</span>
              <select className={inputClass} value={f.dayOfWeek} disabled={!f.enabled} onChange={(e) => setF({ ...f, dayOfWeek: Number(e.target.value) })}>
                {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
              </select>
            </label>
          )}
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">{f.frequency.startsWith("EVERY") ? "Starting at" : "At"}</span>
            <input type="time" className={inputClass} value={f.timeOfDay} disabled={!f.enabled} onChange={(e) => setF({ ...f, timeOfDay: e.target.value })} required />
          </label>
          <label className="space-y-1">
            <span className="block text-xs text-muted-foreground">Keep the newest</span>
            <span className="flex items-center gap-2">
              <input type="number" min={1} max={365} className={`${inputClass} w-20`} value={f.keepCount} onChange={(e) => setF({ ...f, keepCount: Number(e.target.value) })} required />
              <span className="text-sm text-muted-foreground">scheduled backups</span>
            </span>
          </label>
          <Button type="submit" disabled={!dirty || save.isPending}>{save.isPending ? "Saving…" : "Save schedule"}</Button>
          {saved && <span className="text-sm text-green-600 self-center">Saved.</span>}
        </form>
        {f.keepCount < s.keepCount && (
          <p className="text-xs text-amber-600">Saving will delete scheduled backups beyond the newest {f.keepCount}.</p>
        )}
        {save.error && <p className="text-sm text-destructive">{(save.error as Error).message}</p>}

        <div className="grid gap-2 sm:grid-cols-3 text-sm border-t pt-4">
          <div>
            <p className="text-xs text-muted-foreground">Next automatic backup</p>
            <p className="font-medium">{s.enabled ? when(data.nextRunAt) : "Off"}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Last automatic backup</p>
            <p className="font-medium flex items-center gap-2">
              {when(s.lastRunAt)}
              {s.lastStatus && <Badge variant={s.lastStatus === "OK" ? "secondary" : "destructive"}>{s.lastStatus === "OK" ? "OK" : "Failed"}</Badge>}
            </p>
            {s.lastStatus === "FAILED" && s.lastError && <p className="text-xs text-destructive break-words">{s.lastError}</p>}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Storage</p>
            <p className="font-medium">
              {bytes(data.disk.usedByBackupsBytes)} in backups
              {data.disk.freeBytes !== null && <span className="text-muted-foreground font-normal"> · {bytes(data.disk.freeBytes)} free</span>}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export default function BackupsPage() {
  const qc = useQueryClient()
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe })
  const { data, error, isLoading } = useQuery<BackupsResponse>({
    queryKey: ["backups"], queryFn: () => send("/api/backups"), enabled: me?.role === "OWNER",
  })
  const refresh = () => qc.invalidateQueries({ queryKey: ["backups"] })
  const backupNow = useMutation({ mutationFn: () => send("/api/backups", "POST"), onSuccess: refresh })
  const remove = useMutation({ mutationFn: (id: string) => send(`/api/backups/${id}`, "DELETE"), onSuccess: refresh })

  const [kindFilter, setKindFilter] = useState("")
  const table = useTableControls(data?.backups, {
    filter: (b) => !kindFilter || (kindFilter === "FAILED" ? b.status === "FAILED" : b.kind === kindFilter),
    sorters: { created: (b) => b.created_at, type: (b) => b.kind, size: (b) => Number(b.size_bytes ?? 0), by: (b) => b.created_by_name },
    initialSort: { key: "created", dir: "desc" },
  })

  if (me && me.role !== "OWNER") {
    return <main className="p-6"><p className="text-sm text-destructive">Only the owner can manage backups.</p></main>
  }

  return (
    <main className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">Backups</h1><HelpLink slug="backups" /></div>
          <p className="text-sm text-muted-foreground">Copies of the whole database: customers, jobs, invoices, payments and users.</p>
        </div>
        <Button onClick={() => backupNow.mutate()} disabled={backupNow.isPending || !data}>
          {backupNow.isPending ? "Backing up…" : "Back up now"}
        </Button>
      </div>

      {(error || backupNow.error || remove.error) && (
        <p className="text-sm text-destructive">{((error || backupNow.error || remove.error) as Error).message}</p>
      )}
      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}

      {data && <ScheduleCard data={data} onSaved={refresh} />}
      {data && <OffsiteCard onChanged={refresh} />}

      {data && (
        <Card>
          <CardHeader>
            <CardTitle>Backup files</CardTitle>
            <CardDescription>
              Backups marked <b>Offsite</b> also have an encrypted copy at your offsite destination. You can download
              any backup here too. Backup files contain all customer data and password hashes — store them as
              carefully as the server itself.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2 mb-3">
              <FilterSelect label="Type" value={kindFilter} onChange={setKindFilter}
                options={[...Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })), { value: "FAILED", label: "Failed only" }]} />
              <span className="text-xs text-muted-foreground ml-auto">{table.rows.length === table.total ? `${table.total} backups` : `${table.rows.length} of ${table.total}`}</span>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <SortableHead label="Created" sortKey="created" sort={table.sort} onSort={table.toggleSort} />
                  <SortableHead label="Type" sortKey="type" sort={table.sort} onSort={table.toggleSort} />
                  <SortableHead label="Size" sortKey="size" sort={table.sort} onSort={table.toggleSort} />
                  <SortableHead label="By" sortKey="by" sort={table.sort} onSort={table.toggleSort} />
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {table.rows.map((b) => (
                  <TableRow key={b.backup_id} className={b.status === "FAILED" ? "opacity-70" : ""}>
                    <TableCell className="whitespace-nowrap">
                      {when(b.created_at)}
                      {b.status === "FAILED" && <div className="text-xs text-destructive max-w-md break-words">Failed: {b.error}</div>}
                    </TableCell>
                    <TableCell>
                      <Badge variant={b.kind === "SCHEDULED" ? "secondary" : "outline"}>{KIND_LABEL[b.kind] ?? b.kind}</Badge>
                      {b.status === "FAILED" && <Badge variant="destructive" className="ml-1">Failed</Badge>}
                      {b.offsite_at && <Badge variant="outline" className="ml-1" title={`Copied offsite ${when(b.offsite_at)}`}>Offsite</Badge>}
                    </TableCell>
                    <TableCell>
                      {b.status === "OK" ? bytes(b.size_bytes) : "—"}
                      {b.photo_count !== null && <div className="text-xs text-muted-foreground">{b.photo_count} photos</div>}
                    </TableCell>
                    <TableCell className="text-sm">{b.created_by_name ?? (b.kind === "SCHEDULED" ? "Automatic" : "System")}</TableCell>
                    <TableCell className="text-right whitespace-nowrap space-x-1">
                      {b.status === "OK" && (
                        <Button size="sm" variant="outline" asChild>
                          <a href={`/api/backups/${b.backup_id}/download`} download={b.filename}>
                            <Download className="h-4 w-4" /> Database
                          </a>
                        </Button>
                      )}
                      {b.status === "OK" && b.photo_count !== null && b.photo_count > 0 && (
                        <Button size="sm" variant="outline" asChild>
                          <a href={`/api/backups/${b.backup_id}/photos`} title="Photo snapshot as a .tar file">
                            <Download className="h-4 w-4" /> Photos
                          </a>
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" aria-label="Delete backup" title="Delete backup" disabled={remove.isPending}
                        onClick={() => confirm(`Delete the backup from ${when(b.created_at)}? This can't be undone.`) && remove.mutate(b.backup_id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {table.rows.length === 0 && (
                  <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground py-8">{table.total ? noMatchText(table.total, "") : <>No backups yet. Click <b>Back up now</b> to make the first one.</>}</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {data && (
        <Card>
          <CardHeader>
            <CardTitle>Restoring</CardTitle>
            <CardDescription>
              Restoring replaces <b>all</b> current data, so it&apos;s done on the server rather than from this page. Sign in to the
              Pi and run:
            </CardDescription>
          </CardHeader>
          <CardContent>
            <pre className="text-xs bg-muted rounded-md p-3 overflow-x-auto">sudo ~/code/services-manager/deploy/restore.sh {data.folder}/&lt;file&gt;.dump</pre>
            <p className="text-xs text-muted-foreground mt-2">To restore a file you downloaded, copy it back into {data.folder} first. A safety backup is taken before anything is replaced.</p>
          </CardContent>
        </Card>
      )}
    </main>
  )
}
