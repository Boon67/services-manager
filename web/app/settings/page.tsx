"use client"

import { useEffect, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { useCompany, type CompanySettings } from "@/components/company"
import { fetchMe } from "@/components/user-menu"
import { HelpLink } from "@/components/help-link"
import { EmailSettingsCard } from "@/components/email-settings"
import { useQuery } from "@tanstack/react-query"
import { AlertSettingsCard } from "@/components/alert-settings"
import { SETUP_KEYS, useHealthProblems } from "@/components/health-banner"
import Link from "next/link"

export const dynamic = "force-dynamic"

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background w-full"

type Form = Record<keyof CompanySettings, string>

const toForm = (c: CompanySettings): Form =>
  Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v == null ? "" : String(v)])) as Form

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}

export default function SettingsPage() {
  const qc = useQueryClient()
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe })
  const { data: company, error } = useCompany()
  const [form, setForm] = useState<Form | null>(null)
  const [saved, setSaved] = useState(false)
  const setup = useHealthProblems().filter((p) => SETUP_KEYS.includes(p.key))

  useEffect(() => {
    if (company && !form) setForm(toForm(company))
  }, [company, form])

  const save = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, taxRatePct: Number(form!.taxRatePct), paymentTermsDays: Number(form!.paymentTermsDays) }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "Failed to save")
      return data as CompanySettings
    },
    onSuccess: (c) => {
      qc.setQueryData(["company"], c)
      setForm(toForm(c))
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    },
  })

  if (me && me.role !== "OWNER") {
    return <main className="p-4"><p className="text-sm text-destructive">Only the owner can change company settings.</p></main>
  }
  if (error) return <main className="p-4"><p className="text-sm text-destructive">{(error as Error).message}</p></main>
  if (!form) return <main className="p-4 text-sm text-muted-foreground">Loading…</main>

  const f = (k: keyof CompanySettings) => ({
    value: form[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }),
  })

  return (
    <main className="p-4 max-w-3xl mx-auto space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Settings</h1>
          <p className="text-sm text-muted-foreground">Company details shown on invoices, tax and payment terms, and invoice email.</p>
        </div>
        <HelpLink slug="settings" />
      </div>

      {setup.length > 0 && (
        <div role="status" className="rounded-md border border-amber-200 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100 dark:border-amber-900 px-4 py-3 text-sm space-y-1">
          <p className="font-medium">Still to set up</p>
          <ul className="list-disc pl-5 space-y-1">
            {setup.map((p) => (
              <li key={p.key}>
                <span className="font-medium">{p.title}.</span> {p.detail}{" "}
                {p.href !== "/settings" && <Link href={p.href} className="underline whitespace-nowrap">Set it up</Link>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Card>
          <CardHeader>
            <CardTitle>Company</CardTitle>
            <CardDescription>The name appears at the top of the menu and on the sign-in screen; the rest is printed on invoices.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Company name"><input className={inputClass} required {...f("companyName")} /></Field>
              <Field label="Legal name" hint="If different (e.g. “Apex HVAC LLC”)"><input className={inputClass} {...f("legalName")} /></Field>
              <Field label="Phone"><input className={inputClass} {...f("phone")} /></Field>
              <Field label="Email"><input className={inputClass} type="email" {...f("email")} /></Field>
            </div>
            <Field label="Address line 1"><input className={inputClass} {...f("addressLine1")} /></Field>
            <Field label="Address line 2"><input className={inputClass} {...f("addressLine2")} /></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="City"><input className={inputClass} {...f("city")} /></Field>
              <Field label="State"><input className={inputClass} {...f("state")} /></Field>
              <Field label="ZIP"><input className={inputClass} {...f("postalCode")} /></Field>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Invoicing</CardTitle>
            <CardDescription>Changes apply to new work orders and invoices. Existing ones keep the tax they were created with.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Field label="Sales tax %" hint="0 to 30"><input className={inputClass} type="number" min={0} max={30} step="0.001" {...f("taxRatePct")} /></Field>
              <Field label="Payment terms (days)" hint="0 = due on receipt"><input className={inputClass} type="number" min={0} max={365} {...f("paymentTermsDays")} /></Field>
              <Field label="Time zone" hint="e.g. America/Chicago"><input className={inputClass} {...f("timezone")} /></Field>
            </div>
            <Field label="Invoice footer" hint="Printed at the bottom of every invoice — payment instructions, license numbers, thank-you note.">
              <textarea className="border rounded-md p-2 text-sm bg-background w-full min-h-24" maxLength={1000} {...f("invoiceFooter")} />
            </Field>
          </CardContent>
        </Card>

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save settings"}</Button>
          {saved && <span className="text-sm text-green-600">Saved.</span>}
          {save.error && <span className="text-sm text-destructive">{(save.error as Error).message}</span>}
        </div>
      </form>

      <EmailSettingsCard />
      <AlertSettingsCard />
    </main>
  )
}
