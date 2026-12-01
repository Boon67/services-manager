"use client"

import { useState } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background w-full"

const TIMEZONES = [
  "America/New_York", "America/Chicago", "America/Denver", "America/Phoenix",
  "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu",
]

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}

/** First-run wizard: company profile, then the owner account. */
export default function SetupPage() {
  const [step, setStep] = useState<1 | 2>(1)
  const [company, setCompany] = useState({
    companyName: "", phone: "", email: "", addressLine1: "", city: "", state: "", postalCode: "",
    taxRatePct: "0", paymentTermsDays: "30",
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Chicago",
  })
  const [owner, setOwner] = useState({ fullName: "", username: "", email: "", password: "", confirm: "" })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const c = (k: keyof typeof company) => ({ value: company[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setCompany({ ...company, [k]: e.target.value }) })
  const o = (k: keyof typeof owner) => ({ value: owner[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setOwner({ ...owner, [k]: e.target.value }) })

  async function finish(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (owner.password !== owner.confirm) { setError("Passwords don't match."); return }
    setBusy(true)
    try {
      const res = await fetch("/api/setup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          company: { ...company, taxRatePct: Number(company.taxRatePct), paymentTermsDays: Number(company.paymentTermsDays) },
          owner: { fullName: owner.fullName, username: owner.username, email: owner.email, password: owner.password },
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "Setup failed")
      window.location.href = "/help/getting-started"
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>Welcome to Services Manager</CardTitle>
          <CardDescription>
            Step {step} of 2 — {step === 1 ? "tell us about your company. You can change any of this later in Settings." : "create the owner account. The owner manages users and settings."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {step === 1 ? (
            <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (company.companyName.trim()) setStep(2) }}>
              <Field label="Company name *"><input className={inputClass} autoFocus required {...c("companyName")} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Phone"><input className={inputClass} {...c("phone")} /></Field>
                <Field label="Email"><input className={inputClass} type="email" {...c("email")} /></Field>
              </div>
              <Field label="Street address"><input className={inputClass} {...c("addressLine1")} /></Field>
              <div className="grid grid-cols-3 gap-3">
                <Field label="City"><input className={inputClass} {...c("city")} /></Field>
                <Field label="State"><input className={inputClass} {...c("state")} /></Field>
                <Field label="ZIP"><input className={inputClass} {...c("postalCode")} /></Field>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Field label="Sales tax %" hint="Applied to invoices">
                  <input className={inputClass} type="number" min={0} max={30} step="0.001" {...c("taxRatePct")} />
                </Field>
                <Field label="Payment terms" hint="Days until due">
                  <input className={inputClass} type="number" min={0} max={365} {...c("paymentTermsDays")} />
                </Field>
                <Field label="Time zone">
                  <select className={inputClass} {...c("timezone")}>
                    {[...new Set([company.timezone, ...TIMEZONES])].map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                  </select>
                </Field>
              </div>
              <Button type="submit" className="w-full" disabled={!company.companyName.trim()}>Next</Button>
            </form>
          ) : (
            <form className="space-y-4" onSubmit={finish}>
              <Field label="Your name *"><input className={inputClass} autoFocus required {...o("fullName")} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Username *" hint="Used to sign in"><input className={inputClass} autoComplete="username" required {...o("username")} /></Field>
                <Field label="Email"><input className={inputClass} type="email" {...o("email")} /></Field>
              </div>
              <Field label="Password *" hint="At least 10 characters">
                <input className={inputClass} type="password" autoComplete="new-password" required {...o("password")} />
              </Field>
              <Field label="Confirm password *">
                <input className={inputClass} type="password" autoComplete="new-password" required {...o("confirm")} />
              </Field>
              {error && <p className="text-sm text-destructive">{error}</p>}
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setStep(1)} disabled={busy}>Back</Button>
                <Button type="submit" className="flex-1" disabled={busy || !owner.username || !owner.fullName || !owner.password}>
                  {busy ? "Setting up…" : "Finish setup"}
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </main>
  )
}
