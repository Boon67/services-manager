"use client"

/**
 * Banner across the top of every page for the office manager and owner when
 * something that protects the business isn't working (lib/health.ts).
 * Errors always show; warnings can be hidden for the browser session.
 * Setup reminders (SETUP_KEYS) aren't bannered; the sidebar shows them as a
 * dot on the Settings icon and the Settings page lists them.
 */

import { useEffect, useState } from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import { AlertTriangle, X } from "lucide-react"
import { fetchMe } from "@/components/user-menu"

interface Problem { key: string; level: "error" | "warning"; title: string; detail: string; href: string }

const HIDDEN_KEY = "sm-hidden-warnings"

/** Things that were never set up (not failures). Shown as a dot on the Settings nav icon instead of a banner. */
export const SETUP_KEYS = ["offsite.off", "email.off"]

/** Current health problems, for the office manager and owner. */
export function useHealthProblems(): Problem[] {
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false })
  const allowed = me?.role === "OWNER" || me?.role === "OFFICE_MANAGER"
  const { data } = useQuery({
    queryKey: ["health-status"],
    queryFn: async () => {
      const res = await fetch("/api/health/status")
      if (!res.ok) return { problems: [] as Problem[] }
      return (await res.json()) as { problems: Problem[] }
    },
    enabled: allowed,
    refetchInterval: 5 * 60_000,
  })
  return allowed ? data?.problems ?? [] : []
}

export function HealthBanner() {
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false })
  const allowed = me?.role === "OWNER" || me?.role === "OFFICE_MANAGER"
  const problems = useHealthProblems()
  const [hidden, setHidden] = useState<string[]>([])
  useEffect(() => {
    try { setHidden(JSON.parse(sessionStorage.getItem(HIDDEN_KEY) ?? "[]")) } catch { /* ignore */ }
  }, [])
  const hide = (key: string) => {
    const next = [...hidden, key]
    setHidden(next)
    sessionStorage.setItem(HIDDEN_KEY, JSON.stringify(next))
  }

  const shown = problems.filter((p) => !SETUP_KEYS.includes(p.key) && (p.level === "error" || !hidden.includes(p.key)))
  if (!allowed || shown.length === 0) return null
  return (
    <div className="print:hidden">
      {shown.map((p) => (
        <div key={p.key} role={p.level === "error" ? "alert" : "status"}
          className={`flex items-start gap-3 px-4 py-2 text-sm border-b ${p.level === "error"
            ? "bg-red-50 text-red-900 border-red-200 dark:bg-red-950 dark:text-red-100 dark:border-red-900"
            : "bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950 dark:text-amber-100 dark:border-amber-900"}`}>
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <div className="flex-1">
            <span className="font-medium">{p.title}.</span> {p.detail}{" "}
            {me?.role === "OWNER" && <Link href={p.href} className="underline whitespace-nowrap">Fix this</Link>}
          </div>
          {p.level === "warning" && (
            <button type="button" aria-label="Hide for now" title="Hide until you next sign in" onClick={() => hide(p.key)} className="opacity-70 hover:opacity-100">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
