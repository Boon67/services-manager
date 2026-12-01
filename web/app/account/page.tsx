"use client"

import { Suspense, useState } from "react"
import { useSearchParams } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { fetchMe } from "@/components/user-menu"
import { HelpLink } from "@/components/help-link"

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background w-full"

function AccountForm() {
  const required = useSearchParams().get("required") === "1"
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe })
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    if (next !== confirm) { setError("New passwords don't match."); return }
    setBusy(true)
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "Failed to change password")
      setDone(true)
      setCurrent(""); setNext(""); setConfirm("")
      if (required || me?.mustChangePassword) window.location.href = "/"
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="p-4 max-w-md mx-auto space-y-4">
      <div>
        <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">Account</h1><HelpLink slug="account" /></div>
        {me && <p className="text-sm text-muted-foreground">{me.fullName} · {me.username} · {me.role.replace("_", " ").toLowerCase()}</p>}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Change password</CardTitle>
          <CardDescription>
            {required || me?.mustChangePassword
              ? "You're using a temporary password. Choose a new one to continue."
              : "Changing your password signs you out on your other devices."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <label className="block space-y-1">
              <span className="text-sm font-medium">Current password</span>
              <input className={inputClass} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">New password (min 10 characters)</span>
              <input className={inputClass} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">Confirm new password</span>
              <input className={inputClass} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </label>
            {error && <p className="text-sm text-destructive">{error}</p>}
            {done && <p className="text-sm text-green-600">Password changed.</p>}
            <Button type="submit" disabled={busy || !current || !next}>{busy ? "Saving…" : "Change password"}</Button>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}

export default function AccountPage() {
  return (
    <Suspense>
      <AccountForm />
    </Suspense>
  )
}
