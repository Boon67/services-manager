"use client"

/** Settings → Alerts (owner): who gets problem alerts, and an optional heartbeat URL. */

import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"

interface AlertView {
  enabled: boolean; alertEmail: string | null; heartbeatUrl: string | null; recipient: string | null
  lastCheckAt: string | null; lastHeartbeatAt: string | null; lastHeartbeatError: string | null; activeAlerts: number
}

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background w-full"

async function send(url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? "Request failed")
  return data
}

export function AlertSettingsCard() {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ["alert-settings"], queryFn: () => send("/api/settings/alerts") as Promise<AlertView> })
  const [f, setF] = useState({ enabled: true, alertEmail: "", heartbeatUrl: "" })
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => {
    if (data) setF({ enabled: data.enabled, alertEmail: data.alertEmail ?? "", heartbeatUrl: data.heartbeatUrl ?? "" })
  }, [data])

  const save = useMutation({
    mutationFn: () => send("/api/settings/alerts", "PATCH", f),
    onSuccess: (d) => { qc.setQueryData(["alert-settings"], d); setMsg({ ok: true, text: "Saved." }) },
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })
  const test = useMutation({
    mutationFn: () => send("/api/settings/alerts/test", "POST"),
    onSuccess: (r: { to: string; heartbeat: string | null }) => setMsg({ ok: true, text: `Test alert sent to ${r.to}.${r.heartbeat ? ` ${r.heartbeat}` : ""}` }),
    onError: (e) => setMsg({ ok: false, text: (e as Error).message }),
  })
  if (!data) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Alerts</CardTitle>
        <CardDescription>
          The server checks itself every 15 minutes and emails you if backups or offsite copies stop, the disk is
          nearly full, or the app crashes — at most once a day per problem, plus a note when it&apos;s fixed.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setMsg(null); save.mutate() }}>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Email me about problems
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 block">
              <span className="block text-xs text-muted-foreground">Send alerts to</span>
              <input type="email" className={inputClass} value={f.alertEmail} placeholder={data.recipient ?? "you@example.com"} onChange={(e) => setF({ ...f, alertEmail: e.target.value })} />
              <span className="block text-xs text-muted-foreground">
                {f.alertEmail ? "" : data.recipient ? `Empty = your account email (${data.recipient}).` : "No owner or company email on file — enter one."}
              </span>
            </label>
            <label className="space-y-1 block">
              <span className="block text-xs text-muted-foreground">Heartbeat URL (optional)</span>
              <input className={inputClass} value={f.heartbeatUrl} placeholder="https://hc-ping.com/…" onChange={(e) => setF({ ...f, heartbeatUrl: e.target.value })} />
              <span className="block text-xs text-muted-foreground">
                A free monitor such as healthchecks.io alerts you if the Pi stops checking in — e.g. a power cut or a dead disk, which this server can&apos;t email you about. Set its period to 15 minutes.
              </span>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button>
            <Button type="button" variant="outline" disabled={test.isPending} onClick={() => { setMsg(null); test.mutate() }}>
              {test.isPending ? "Sending…" : "Send test alert"}
            </Button>
            {msg && <span className={`text-sm ${msg.ok ? "text-green-700" : "text-destructive"}`}>{msg.text}</span>}
          </div>
          <p className="text-xs text-muted-foreground">
            Last check: {data.lastCheckAt ? new Date(data.lastCheckAt).toLocaleString() : "not yet"}
            {data.heartbeatUrl && <> · Last heartbeat: {data.lastHeartbeatAt ? new Date(data.lastHeartbeatAt).toLocaleString() : "never"}</>}
            {data.lastHeartbeatError && <span className="text-destructive"> · {data.lastHeartbeatError}</span>}
          </p>
        </form>
      </CardContent>
    </Card>
  )
}
