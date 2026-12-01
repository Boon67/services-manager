"use client"

import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FilterSelect, SortableHead, TableToolbar, noMatchText, useTableControls } from "@/components/data-table"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { fetchMe } from "@/components/user-menu"
import { HelpLink } from "@/components/help-link"

export const dynamic = "force-dynamic"

type Role = "TECHNICIAN" | "DISPATCHER" | "OFFICE_MANAGER" | "OWNER"
const ROLES: Role[] = ["OWNER", "OFFICE_MANAGER", "DISPATCHER", "TECHNICIAN"]
const roleLabel = (r: string) => r.replace("_", " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())

interface UserRow {
  user_id: string
  username: string
  full_name: string
  email: string
  role: Role
  is_active: boolean
  must_change_password: boolean
  last_login_at: string | null
  active_sessions: number
}

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background"

async function api(path: string, method: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? "Request failed")
  return data
}

const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleString() : "never")

export default function UsersPage() {
  const qc = useQueryClient()
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe })
  const { data, error, isLoading } = useQuery<UserRow[]>({
    queryKey: ["users"],
    queryFn: () => api("/api/users", "GET"),
    enabled: me?.role === "OWNER",
  })

  // Shown once after create/reset — the server never returns it again.
  const [secret, setSecret] = useState<{ username: string; password: string } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const [form, setForm] = useState({ username: "", fullName: "", email: "", role: "TECHNICIAN" as Role, password: "" })

  const refresh = () => qc.invalidateQueries({ queryKey: ["users"] })
  const onError = (e: Error) => setActionError(e.message)

  const create = useMutation({
    mutationFn: () => api("/api/users", "POST", { ...form, password: form.password || undefined }),
    onSuccess: (res) => {
      if (res.temporaryPassword) setSecret({ username: form.username, password: res.temporaryPassword })
      setForm({ username: "", fullName: "", email: "", role: "TECHNICIAN", password: "" })
      setActionError(null)
      refresh()
    },
    onError,
  })

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown> }) => api(`/api/users/${id}`, "PATCH", patch),
    onSuccess: () => { setActionError(null); refresh() },
    onError,
  })

  const reset = useMutation({
    mutationFn: (u: UserRow) => api(`/api/users/${u.user_id}/reset-password`, "POST", {}),
    onSuccess: (res, u) => { setSecret({ username: u.username, password: res.temporaryPassword }); setActionError(null); refresh() },
    onError,
  })

  const signOut = useMutation({
    mutationFn: (u: UserRow) => api(`/api/users/${u.user_id}/sessions`, "DELETE"),
    onSuccess: () => { setActionError(null); refresh() },
    onError,
  })

  const [roleFilter, setRoleFilter] = useState("")
  const [activeFilter, setActiveFilter] = useState("")
  const table = useTableControls(data, {
    filter: (u) => (!roleFilter || u.role === roleFilter) && (!activeFilter || String(u.is_active) === activeFilter),
    search: (u) => [u.username, u.full_name, u.email, u.role],
    sorters: { user: (u) => u.full_name, role: (u) => u.role, status: (u) => (u.is_active ? 0 : 1), last: (u) => u.last_login_at },
    initialSort: { key: "user", dir: "asc" },
  })

  if (me && me.role !== "OWNER") {
    return <main className="p-4"><p className="text-sm text-destructive">Only the owner can manage users.</p></main>
  }

  return (
    <main className="p-4 max-w-6xl mx-auto space-y-4">
      <div>
        <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">Users</h1><HelpLink slug="users" /></div>
        <p className="text-sm text-muted-foreground">Create logins, change roles, deactivate accounts and reset passwords.</p>
      </div>

      {secret && (
        <Card className="border-amber-500">
          <CardContent className="pt-4 flex flex-wrap items-center gap-3">
            <span className="text-sm">
              Temporary password for <b>{secret.username}</b>:{" "}
              <code className="px-2 py-1 rounded bg-muted font-mono">{secret.password}</code>
            </span>
            <span className="text-xs text-muted-foreground">Share it securely — it won&apos;t be shown again. They&apos;ll choose a new one at sign-in.</span>
            <Button size="sm" variant="outline" className="ml-auto" onClick={() => setSecret(null)}>Dismiss</Button>
          </CardContent>
        </Card>
      )}
      {(error || actionError) && <p className="text-sm text-destructive">{actionError ?? (error as Error).message}</p>}

      <Card>
        <CardHeader>
          <CardTitle>Add user</CardTitle>
          <CardDescription>Leave the password blank to generate a temporary one. New users must change it at first sign-in.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="grid grid-cols-1 md:grid-cols-6 gap-2"
            onSubmit={(e) => { e.preventDefault(); create.mutate() }}
          >
            <input className={inputClass} placeholder="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            <input className={inputClass} placeholder="Full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            <input className={inputClass} placeholder="email (optional)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <select className={inputClass} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
            </select>
            <input className={inputClass} type="password" placeholder="password (optional)" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            <Button type="submit" disabled={create.isPending || !form.username || !form.fullName}>Add user</Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>All users</CardTitle>
          <CardDescription>{isLoading ? "Loading…" : `${data?.filter((u) => u.is_active).length ?? 0} active, ${data?.filter((u) => !u.is_active).length ?? 0} deactivated.`}</CardDescription>
        </CardHeader>
        <CardContent>
          <TableToolbar search={table.search} onSearch={table.setSearch} placeholder="Search name, username, email…" shown={table.rows.length} total={table.total}>
            <FilterSelect label="Role" value={roleFilter} onChange={setRoleFilter} options={ROLES.map((r) => ({ value: r, label: roleLabel(r) }))} />
            <FilterSelect label="Status" value={activeFilter} onChange={setActiveFilter} options={[{ value: "true", label: "Active" }, { value: "false", label: "Deactivated" }]} />
          </TableToolbar>
          <Table>
            <TableHeader>
              <TableRow>
                <SortableHead label="User" sortKey="user" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Role" sortKey="role" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Status" sortKey="status" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Last sign-in" sortKey="last" sort={table.sort} onSort={table.toggleSort} />
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.rows.map((u) => {
                const self = u.user_id === me?.userId
                return (
                  <TableRow key={u.user_id} className={u.is_active ? "" : "opacity-60"}>
                    <TableCell>
                      <div className="font-medium">{u.full_name}{self && <span className="text-xs text-muted-foreground"> (you)</span>}</div>
                      <div className="text-xs text-muted-foreground">{u.username}{u.email ? ` · ${u.email}` : ""}</div>
                    </TableCell>
                    <TableCell>
                      <select
                        className={inputClass}
                        value={u.role}
                        disabled={self || update.isPending}
                        onChange={(e) => update.mutate({ id: u.user_id, patch: { role: e.target.value } })}
                      >
                        {ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
                      </select>
                    </TableCell>
                    <TableCell className="space-x-1">
                      {u.is_active ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Deactivated</Badge>}
                      {u.must_change_password && <Badge variant="outline">Temp password</Badge>}
                    </TableCell>
                    <TableCell className="text-sm">
                      {fmtDate(u.last_login_at)}
                      <div className="text-xs text-muted-foreground">{u.active_sessions} active session{u.active_sessions === 1 ? "" : "s"}</div>
                    </TableCell>
                    <TableCell className="text-right space-x-2 whitespace-nowrap">
                      <Button size="sm" variant="outline" disabled={reset.isPending}
                        onClick={() => confirm(`Reset password for ${u.username}? They'll be signed out everywhere.`) && reset.mutate(u)}>
                        Reset password
                      </Button>
                      <Button size="sm" variant="outline" disabled={u.active_sessions === 0 || signOut.isPending}
                        onClick={() => signOut.mutate(u)}>
                        Sign out
                      </Button>
                      {!self && (
                        <Button size="sm" variant={u.is_active ? "destructive" : "secondary"} disabled={update.isPending}
                          onClick={() => (u.is_active ? confirm(`Deactivate ${u.username}? They won't be able to sign in.`) : true) &&
                            update.mutate({ id: u.user_id, patch: { isActive: !u.is_active } })}>
                          {u.is_active ? "Deactivate" : "Reactivate"}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
              {!isLoading && table.rows.length === 0 && (
                <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground py-8">{noMatchText(table.total, "No users.")}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  )
}
