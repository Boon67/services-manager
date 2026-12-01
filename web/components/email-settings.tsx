"use client"

/** Settings → Email: the SMTP server used to send invoices. Owner only. */

import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"

interface EmailSettings {
  enabled: boolean
  host: string | null
  port: number
  security: "STARTTLS" | "TLS" | "NONE"
  username: string | null
  fromAddress: string | null
  fromName: string | null
  replyTo: string | null
  passwordSet: boolean
  ready: boolean
}

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background w-full"

async function send(url: string, method = "GET", body?: unknown) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
  return data
}

const PRESETS: { label: string; host: string; port: number; security: EmailSettings["security"]; note: string }[] = [
  { label: "Gmail / Google Workspace", host: "smtp.gmail.com", port: 587, security: "STARTTLS", note: "Use an app password (Google Account → Security → App passwords), not your normal password." },
  { label: "Microsoft 365 / Outlook", host: "smtp.office365.com", port: 587, security: "STARTTLS", note: "SMTP AUTH must be enabled for the mailbox in the Microsoft 365 admin center." },
  { label: "Fastmail", host: "smtp.fastmail.com", port: 465, security: "TLS", note: "Create an app password under Settings → Privacy & Security." },
]

export function EmailSettingsCard() {
  const qc = useQueryClient()
  const { data, error } = useQuery<EmailSettings>({ queryKey: ["email-settings"], queryFn: () => send("/api/settings/email") })
  const [f, setF] = useState<Omit<EmailSettings, "passwordSet" | "ready"> | null>(null)
  const [password, setPassword] = useState("")
  const [testTo, setTestTo] = useState("")
  const [note, setNote] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (data && !f) {
      const { passwordSet: _p, ready: _r, ...rest } = data
      setF(rest)
    }
  }, [data, f])

  const save = useMutation({
    mutationFn: () => send("/api/settings/email", "PATCH", { ...f, ...(password ? { password } : {}) }),
    onSuccess: (d: EmailSettings) => {
      setPassword("")
      setMsg({ ok: true, text: d.ready ? "Saved. Invoice email is on." : "Saved. Email is off until you turn it on." })
      qc.setQueryData(["email-settings"], d)
      qc.invalidateQueries({ queryKey: ["email-status"] })
    },
    onError: (e: Error) => setMsg({ ok: false, text: e.message }),
  })
  const clearPassword = useMutation({
    mutationFn: () => send("/api/settings/email", "PATCH", { password: "" }),
    onSuccess: (d: EmailSettings) => qc.setQueryData(["email-settings"], d),
  })
  const test = useMutation({
    mutationFn: () => send("/api/settings/email/test", "POST", { to: testTo }),
    onSuccess: () => setMsg({ ok: true, text: `Test email sent to ${testTo}. Check that inbox (and spam).` }),
    onError: (e: Error) => setMsg({ ok: false, text: e.message }),
  })

  if (error) return <p className="text-sm text-destructive">{(error as Error).message}</p>
  if (!f || !data) return null
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Email
          <Badge variant={data.ready ? "default" : "secondary"}>{data.ready ? "On" : "Off"}</Badge>
        </CardTitle>
        <CardDescription>
          The mail server used to email invoices (PDF attached) to customers. Customers reply to the reply-to address,
          or the from address if that&apos;s blank.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setMsg(null); save.mutate() }}>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.enabled} onChange={(e) => set("enabled", e.target.checked)} />
            Send invoices by email
          </label>
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="text-muted-foreground self-center">Quick fill:</span>
            {PRESETS.map((p) => (
              <button key={p.label} type="button" className="border rounded px-2 py-1 hover:bg-accent"
                onClick={() => { setF({ ...f, host: p.host, port: p.port, security: p.security }); setNote(p.note) }}>
                {p.label}
              </button>
            ))}
          </div>
          {note && <p className="text-xs text-muted-foreground">{note}</p>}
          <div className="grid grid-cols-6 gap-3">
            <L label="SMTP host" className="col-span-3"><input className={inputClass} value={f.host ?? ""} onChange={(e) => set("host", e.target.value)} placeholder="smtp.example.com" /></L>
            <L label="Port" className="col-span-1"><input className={inputClass} type="number" min={1} max={65535} value={f.port} onChange={(e) => set("port", Number(e.target.value))} /></L>
            <L label="Security" className="col-span-2">
              <select className={inputClass} value={f.security} onChange={(e) => set("security", e.target.value as EmailSettings["security"])}>
                <option value="STARTTLS">STARTTLS (port 587)</option>
                <option value="TLS">SSL/TLS (port 465)</option>
                <option value="NONE">None (local relay only)</option>
              </select>
            </L>
            <L label="Username" className="col-span-3"><input className={inputClass} autoComplete="off" value={f.username ?? ""} onChange={(e) => set("username", e.target.value)} /></L>
            <L label="Password" className="col-span-3" hint={data.passwordSet ? "A password is saved. Leave blank to keep it." : undefined}>
              <div className="flex gap-2">
                <input className={inputClass} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)}
                  placeholder={data.passwordSet ? "••••••••" : ""} />
                {data.passwordSet && (
                  <Button type="button" size="sm" variant="ghost" onClick={() => confirm("Remove the saved SMTP password?") && clearPassword.mutate()}>Clear</Button>
                )}
              </div>
            </L>
            <L label="From address" className="col-span-3"><input className={inputClass} type="email" value={f.fromAddress ?? ""} onChange={(e) => set("fromAddress", e.target.value)} placeholder="billing@yourcompany.com" /></L>
            <L label="From name" className="col-span-3"><input className={inputClass} value={f.fromName ?? ""} onChange={(e) => set("fromName", e.target.value)} placeholder="Your company" /></L>
            <L label="Reply-to (optional)" className="col-span-3"><input className={inputClass} type="email" value={f.replyTo ?? ""} onChange={(e) => set("replyTo", e.target.value)} /></L>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save email settings"}</Button>
            <span className="text-muted-foreground text-sm">then</span>
            <input className="border rounded-md h-9 px-2 text-sm bg-background w-56" type="email" placeholder="you@example.com" aria-label="Send test to"
              value={testTo} onChange={(e) => setTestTo(e.target.value)} />
            <Button type="button" variant="outline" disabled={test.isPending || !testTo || !data.ready} onClick={() => { setMsg(null); test.mutate() }}>
              {test.isPending ? "Sending…" : "Send test"}
            </Button>
          </div>
          {msg && <p className={`text-sm ${msg.ok ? "text-green-600" : "text-destructive"}`}>{msg.text}</p>}
        </form>
      </CardContent>
    </Card>
  )
}

function L({ label, hint, className, children }: { label: string; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={`text-sm space-y-1 block ${className ?? ""}`}>
      <span className="text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}
