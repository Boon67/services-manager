"use client"

import { useMemo, useState } from "react"
import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FilterSelect, SortableHead, TableToolbar, noMatchText, useTableControls } from "@/components/data-table"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { fetchMe } from "@/components/user-menu"
import { HelpLink } from "@/components/help-link"

export const dynamic = "force-dynamic"

interface AuditRow {
  audit_id: string
  created_at: string
  action: string
  entity_type: string | null
  entity_id: string | null
  details: Record<string, unknown>
  ip: string | null
  actor: string | null
}

const CATEGORIES: [string, string][] = [
  ["", "All activity"],
  ["auth.login_failed", "Failed sign-ins"],
  ["auth", "Sign-ins & passwords"],
  ["user", "User management"],
  ["settings", "Settings"],
  ["payment", "Payments"],
  ["invoice", "Invoices"],
  ["job", "Jobs"],
  ["work_order", "Work orders"],
  ["backup", "Backups"],
]

const LABELS: Record<string, string> = {
  "auth.login": "Signed in",
  "auth.logout": "Signed out",
  "auth.login_failed": "Failed sign-in",
  "auth.login_throttled": "Sign-in blocked (too many attempts)",
  "auth.password_change": "Changed own password",
  "user.create": "Created user",
  "user.update": "Updated user",
  "user.deactivate": "Deactivated user",
  "user.reactivate": "Reactivated user",
  "user.password_reset": "Reset password",
  "user.signout_all": "Signed user out everywhere",
  "settings.update": "Changed settings",
  "setup.complete": "Completed setup",
  "payment.record": "Recorded payment",
  "payment.void": "Voided payment",
  "invoice.create": "Created invoice",
  "job.status": "Changed job status",
  "job.schedule": "Scheduled job",
  "work_order.approve": "Work order signed",
  "work_order.decline": "Work order declined",
  "backup.create": "Made a backup",
  "backup.download": "Downloaded a backup",
  "backup.delete": "Deleted a backup",
  "backup.schedule_update": "Changed backup schedule",
}

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background"

function summarize(details: Record<string, unknown>): string {
  return Object.entries(details)
    .map(([k, v]) => {
      if (v && typeof v === "object" && "from" in v && "to" in v) {
        const c = v as { from: unknown; to: unknown }
        return `${k}: ${String(c.from ?? "—")} → ${String(c.to ?? "—")}`
      }
      return `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`
    })
    .join(" · ")
}

export default function AuditPage() {
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe })
  const [action, setAction] = useState("")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")

  const q = useInfiniteQuery({
    queryKey: ["audit", action, from, to],
    enabled: me?.role === "OWNER",
    initialPageParam: "",
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({ limit: "100" })
      if (action) params.set("action", action)
      if (from) params.set("from", from)
      if (to) params.set("to", to)
      if (pageParam) params.set("before", pageParam)
      const res = await fetch(`/api/audit?${params}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "Failed to load audit log")
      return data as AuditRow[]
    },
    getNextPageParam: (last) => (last.length === 100 ? last[last.length - 1].audit_id : undefined),
  })

  const allRows = useMemo(() => q.data?.pages.flat() ?? [], [q.data])
  const table = useTableControls(allRows, {
    search: (r) => [r.actor, r.ip, LABELS[r.action] ?? r.action, r.action, summarize(r.details)],
    sorters: { when: (r) => r.created_at, who: (r) => r.actor, what: (r) => LABELS[r.action] ?? r.action },
  })

  if (me && me.role !== "OWNER") {
    return <main className="p-4"><p className="text-sm text-destructive">Only the owner can view the audit log.</p></main>
  }
  const rows = table.rows

  return (
    <main className="p-4 max-w-6xl mx-auto space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Audit log</h1>
          <p className="text-sm text-muted-foreground">Who did what, and when. Entries can&apos;t be edited or deleted from the app.</p>
        </div>
        <HelpLink slug="audit-log" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Activity</CardTitle>
          <CardDescription className="flex flex-wrap gap-2 pt-2">
            <select className={inputClass} value={action} onChange={(e) => setAction(e.target.value)} aria-label="Category">
              {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <input type="date" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
            <input type="date" className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
          </CardDescription>
        </CardHeader>
        <CardContent>
          {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
          <TableToolbar search={table.search} onSearch={table.setSearch} placeholder="Search loaded entries…" shown={rows.length} total={table.total} />
          <Table>
            <TableHeader>
              <TableRow>
                <SortableHead label="When" sortKey="when" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Who" sortKey="who" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="What" sortKey="what" sort={table.sort} onSort={table.toggleSort} />
                <TableHead>Details</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.audit_id}>
                  <TableCell className="whitespace-nowrap text-sm">{new Date(r.created_at).toLocaleString()}</TableCell>
                  <TableCell className="text-sm">
                    {r.actor ?? <span className="text-muted-foreground">unknown</span>}
                    {r.ip && <div className="text-xs text-muted-foreground">{r.ip}</div>}
                  </TableCell>
                  <TableCell>
                    <Badge variant={r.action.includes("failed") || r.action.includes("throttled") || r.action.endsWith("void") ? "destructive" : "secondary"}>
                      {LABELS[r.action] ?? r.action}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-md break-words">{summarize(r.details)}</TableCell>
                </TableRow>
              ))}
              {!q.isLoading && rows.length === 0 && (
                <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground py-8">No activity matches these filters.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
          {q.hasNextPage && (
            <div className="pt-4 text-center">
              <Button variant="outline" size="sm" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>
                {q.isFetchingNextPage ? "Loading…" : "Load older"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  )
}
