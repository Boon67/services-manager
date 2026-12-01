"use client"

/**
 * Offsite backups card on the Backups page (owner only): destination (S3-
 * compatible bucket or USB folder), encryption passphrase, frequency,
 * retention, connection test, "Upload now", and the last run's status.
 */

import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CloudUpload } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

type Destination = "S3" | "FOLDER"
type Frequency = "EVERY_BACKUP" | "DAILY" | "WEEKLY"

export interface OffsiteStatus {
  enabled: boolean; destination: Destination
  s3Endpoint: string | null; s3Region: string | null; s3Bucket: string | null; s3Prefix: string; s3AccessKeyId: string | null
  folderPath: string | null; frequency: Frequency; keepCount: number
  runningSince: string | null; lastRunAt: string | null; lastStatus: "OK" | "FAILED" | null; lastError: string | null
  lastSuccessAt: string | null; lastBackupFilename: string | null; lastBytesUploaded: number | null
  secretSet: boolean; passphraseSet: boolean; ready: boolean
}

const PRESETS: { label: string; endpoint: string; region: string; hint: string }[] = [
  { label: "Backblaze B2", endpoint: "https://s3.us-west-004.backblazeb2.com", region: "us-west-004", hint: "Use the S3 endpoint shown on your bucket's page; the region is the part after “s3.”. Create an application key limited to this bucket." },
  { label: "Amazon S3", endpoint: "", region: "us-east-1", hint: "Leave the endpoint empty and set your bucket's region. Use an IAM user that can only access this bucket." },
  { label: "Wasabi", endpoint: "https://s3.us-east-1.wasabisys.com", region: "us-east-1", hint: "Match the endpoint to your bucket's region." },
  { label: "Cloudflare R2", endpoint: "https://<account-id>.r2.cloudflarestorage.com", region: "auto", hint: "Replace <account-id> with your Cloudflare account ID and create an R2 API token for this bucket." },
]

const FREQUENCIES: [Frequency, string][] = [
  ["EVERY_BACKUP", "After every backup"], ["DAILY", "Once a day"], ["WEEKLY", "Once a week"],
]
const inputClass = "border rounded-md h-9 px-2 text-sm bg-background w-full"
const when = (s: string | null) => (s ? new Date(s).toLocaleString() : "—")
const bytes = (n: number | null) => (n === null ? "" : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)

async function send(url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json()
  if (!res.ok && !("ok" in data)) throw new Error(data.error ?? "Request failed")
  return data
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="space-y-1 block">
      <span className="block text-xs text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}

export function OffsiteCard({ onChanged }: { onChanged: () => void }) {
  const qc = useQueryClient()
  const { data: s } = useQuery({
    queryKey: ["offsite"],
    queryFn: () => send("/api/backups/offsite") as Promise<OffsiteStatus>,
    // Poll while an upload is running.
    refetchInterval: (q) => (q.state.data?.runningSince ? 3000 : false),
  })
  const remote = useQuery({
    queryKey: ["offsite", "remote"],
    queryFn: () => send("/api/backups/offsite/remote") as Promise<{ backups: { filename: string; sizeBytes: number; uploadedAt: string | null }[]; error: string | null }>,
    enabled: !!s?.ready,
  })

  const [f, setF] = useState<Partial<OffsiteStatus> & { secret?: string; passphrase?: string; passphrase2?: string }>({})
  const [hint, setHint] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => { if (s) setF((prev) => (Object.keys(prev).length ? prev : { ...s })) }, [s])
  const wasRunning = useRef<string | null>(null)
  useEffect(() => {
    // When a run finishes, refresh the remote list and the backup table (offsite marks).
    if (wasRunning.current && !s?.runningSince) { remote.refetch(); onChanged() }
    wasRunning.current = s?.runningSince ?? null
  }, [s?.runningSince]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: () => {
      if (f.passphrase && f.passphrase !== f.passphrase2) throw new Error("The two passphrases don't match.")
      const body: Record<string, unknown> = {
        enabled: f.enabled, destination: f.destination, frequency: f.frequency, keepCount: f.keepCount,
        s3Endpoint: f.s3Endpoint ?? "", s3Region: f.s3Region ?? "", s3Bucket: f.s3Bucket ?? "", s3Prefix: f.s3Prefix ?? "",
        s3AccessKeyId: f.s3AccessKeyId ?? "", folderPath: f.folderPath ?? "",
      }
      if (f.secret) body.s3SecretAccessKey = f.secret
      if (f.passphrase) body.passphrase = f.passphrase
      return send("/api/backups/offsite", "PATCH", body)
    },
    onSuccess: (data: OffsiteStatus) => {
      qc.setQueryData(["offsite"], data)
      setF({ ...data })
      setSaved(true); setTimeout(() => setSaved(false), 3000)
      remote.refetch()
    },
  })
  const runTest = useMutation({
    mutationFn: () => send("/api/backups/offsite/test", "POST"),
    onSuccess: (r: { ok: boolean; error?: string; label?: string; backups?: number; isNew?: boolean }) =>
      setTest(r.ok
        ? { ok: true, text: `Connected to ${r.label}. ${r.isNew ? "New destination set up with your passphrase." : `Passphrase matches; ${r.backups} backup(s) there.`}` }
        : { ok: false, text: r.error ?? "Test failed" }),
    onError: (e) => setTest({ ok: false, text: (e as Error).message }),
  })
  const runNow = useMutation({
    mutationFn: () => send("/api/backups/offsite/run", "POST"),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["offsite"] }),
  })

  if (!s) return null
  const dest = f.destination ?? s.destination
  const pending = save.isPending
  const running = !!s.runningSince

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CloudUpload className="h-5 w-5" /> Offsite copy
          {s.enabled ? <Badge variant="secondary">On</Badge> : <Badge variant="outline">Off</Badge>}
        </CardTitle>
        <CardDescription>
          Backups on this server don&apos;t survive a fire, theft or a dead disk. Turn this on to send an encrypted copy of
          each backup (database and photos) to cloud storage or a USB drive.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setTest(null); save.mutate() }}>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="dest" checked={dest === "S3"} onChange={() => setF({ ...f, destination: "S3" })} /> Cloud storage (S3-compatible)
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="dest" checked={dest === "FOLDER"} onChange={() => setF({ ...f, destination: "FOLDER" })} /> USB drive / folder
            </label>
          </div>

          {dest === "S3" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="text-muted-foreground self-center">Quick fill:</span>
                {PRESETS.map((p) => (
                  <Button key={p.label} type="button" size="sm" variant="outline"
                    onClick={() => { setF({ ...f, s3Endpoint: p.endpoint, s3Region: p.region }); setHint(p.hint) }}>
                    {p.label}
                  </Button>
                ))}
              </div>
              {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Endpoint (empty for Amazon S3)">
                  <input className={inputClass} value={f.s3Endpoint ?? ""} placeholder="https://s3.us-west-004.backblazeb2.com" onChange={(e) => setF({ ...f, s3Endpoint: e.target.value })} />
                </Field>
                <Field label="Region">
                  <input className={inputClass} value={f.s3Region ?? ""} placeholder="us-west-004" onChange={(e) => setF({ ...f, s3Region: e.target.value })} />
                </Field>
                <Field label="Bucket">
                  <input className={inputClass} value={f.s3Bucket ?? ""} onChange={(e) => setF({ ...f, s3Bucket: e.target.value })} />
                </Field>
                <Field label="Folder in the bucket">
                  <input className={inputClass} value={f.s3Prefix ?? ""} onChange={(e) => setF({ ...f, s3Prefix: e.target.value })} />
                </Field>
                <Field label="Access key ID">
                  <input className={inputClass} value={f.s3AccessKeyId ?? ""} autoComplete="off" onChange={(e) => setF({ ...f, s3AccessKeyId: e.target.value })} />
                </Field>
                <Field label={s.secretSet ? "Secret access key (saved — type to replace)" : "Secret access key"}>
                  <input type="password" className={inputClass} value={f.secret ?? ""} autoComplete="new-password" placeholder={s.secretSet ? "••••••••" : ""} onChange={(e) => setF({ ...f, secret: e.target.value })} />
                </Field>
              </div>
            </div>
          ) : (
            <Field label="Folder" hint="A drive mounted under /media or /mnt, e.g. /media/usb/backups. Keep the drive somewhere other than the Pi most of the time and plug it in for the copy.">
              <input className={inputClass} value={f.folderPath ?? ""} placeholder="/media/usb/backups" onChange={(e) => setF({ ...f, folderPath: e.target.value })} />
            </Field>
          )}

          <div className="rounded-md border p-3 space-y-3">
            <p className="text-sm font-medium">Encryption passphrase {s.passphraseSet && <Badge variant="secondary" className="ml-1">Set</Badge>}</p>
            <p className="text-xs text-muted-foreground">
              Offsite copies are encrypted with this passphrase. <b>Write it down and keep it somewhere safe away from the
              Pi</b> — if the Pi is lost, you need it (and the storage login) to restore. Nobody, including support, can
              recover a lost passphrase. Changing it only works for a new, empty destination.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={s.passphraseSet ? "New passphrase (leave empty to keep)" : "Passphrase (12+ characters)"}>
                <input type="password" className={inputClass} value={f.passphrase ?? ""} autoComplete="new-password" onChange={(e) => setF({ ...f, passphrase: e.target.value })} />
              </Field>
              <Field label="Repeat passphrase">
                <input type="password" className={inputClass} value={f.passphrase2 ?? ""} autoComplete="new-password" onChange={(e) => setF({ ...f, passphrase2: e.target.value })} />
              </Field>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <label className="flex items-center gap-2 text-sm h-9">
              <input type="checkbox" checked={!!f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Offsite copies on
            </label>
            <Field label="Send">
              <select className={inputClass} value={f.frequency ?? "EVERY_BACKUP"} onChange={(e) => setF({ ...f, frequency: e.target.value as Frequency })}>
                {FREQUENCIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="Keep the newest">
              <span className="flex items-center gap-2">
                <input type="number" min={1} max={365} className={`${inputClass} w-20`} value={f.keepCount ?? 30} onChange={(e) => setF({ ...f, keepCount: Number(e.target.value) })} />
                <span className="text-sm text-muted-foreground whitespace-nowrap">offsite copies</span>
              </span>
            </Field>
            <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
            <Button type="button" variant="outline" disabled={!s.ready || runTest.isPending} onClick={() => { setTest(null); runTest.mutate() }}>
              {runTest.isPending ? "Testing…" : "Test connection"}
            </Button>
            <Button type="button" variant="outline" disabled={!s.ready || running || runNow.isPending} onClick={() => runNow.mutate()}>
              {running ? "Uploading…" : "Upload now"}
            </Button>
            {saved && <span className="text-sm text-green-600 self-center">Saved.</span>}
          </div>
          {!s.ready && <p className="text-xs text-muted-foreground">Save the destination and a passphrase, then test the connection.</p>}
          {save.error && <p className="text-sm text-destructive">{(save.error as Error).message}</p>}
          {runNow.error && <p className="text-sm text-destructive">{(runNow.error as Error).message}</p>}
          {test && <p className={`text-sm ${test.ok ? "text-green-700" : "text-destructive"}`}>{test.text}</p>}
        </form>

        <div className="grid gap-2 sm:grid-cols-3 text-sm border-t pt-4">
          <div>
            <p className="text-xs text-muted-foreground">Last offsite copy</p>
            <p className="font-medium flex items-center gap-2">
              {running ? "Uploading now…" : when(s.lastRunAt)}
              {!running && s.lastStatus && <Badge variant={s.lastStatus === "OK" ? "secondary" : "destructive"}>{s.lastStatus === "OK" ? "OK" : "Failed"}</Badge>}
            </p>
            {s.lastStatus === "FAILED" && s.lastError && <p className="text-xs text-destructive break-words">{s.lastError}</p>}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Last successful copy</p>
            <p className="font-medium">{when(s.lastSuccessAt)}</p>
            {s.lastBytesUploaded !== null && <p className="text-xs text-muted-foreground">{bytes(s.lastBytesUploaded)} sent</p>}
          </div>
          <div>
            <p className="text-xs text-muted-foreground">At the destination</p>
            <p className="font-medium">
              {remote.data?.error ? <span className="text-destructive text-xs">{remote.data.error}</span>
                : remote.data ? `${remote.data.backups.length} backup${remote.data.backups.length === 1 ? "" : "s"}` : "—"}
            </p>
            {remote.data?.backups[0] && <p className="text-xs text-muted-foreground">Newest: {when(remote.data.backups[0].uploadedAt)}</p>}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
