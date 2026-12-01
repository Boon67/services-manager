"use client"

import { Fragment, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { HelpLink } from "@/components/help-link"
import { CustomerSelect, type CustomerOption } from "@/components/customer-select"
import { FilterSelect, SortableHead, TableToolbar, noMatchText, useTableControls } from "@/components/data-table"
import { localToday } from "@/lib/dates"
import { currentSince, STATUS_LABEL, shortTime, timeline, type StatusEvent } from "@/lib/job-timeline"

export const dynamic = "force-dynamic"

interface Job {
  job_id: string
  job_type: string
  description: string
  priority: string
  status: string
  customer_name: string
  address: string
  appointment_id: string | null
  time_range: string | null
  technician_id: string | null
  technician_name: string | null
  status_history: StatusEvent[] | null
}

interface Technician {
  technician_id: string
  full_name: string
  skills: string[]
}

type Customer = CustomerOption

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
  return data
}

async function sendJson(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
  return data
}

const statusColor: Record<string, string> = {
  UNSCHEDULED: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  SCHEDULED: "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200",
  EN_ROUTE: "bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200",
  IN_PROGRESS: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200",
  COMPLETED: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  INVOICED: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200",
  CANCELLED: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
}

const STATUS_FILTERS = ["ACTIVE", "ALL", "UNSCHEDULED", "SCHEDULED", "EN_ROUTE", "IN_PROGRESS", "COMPLETED", "INVOICED", "CANCELLED"]
// Work still to be done. Completed jobs are under COMPLETED / All jobs (and on Invoices).
const ACTIVE = ["UNSCHEDULED", "SCHEDULED", "EN_ROUTE", "IN_PROGRESS"]
const PRIORITY_RANK: Record<string, number> = { EMERGENCY: 0, URGENT: 1, STANDARD: 2, FLEXIBLE: 3 }

const inputClass = "border rounded-md h-9 px-2 text-sm bg-background"

/** Postgres returns tstzrange as text like `["2026-11-07 14:00:00+00","2026-11-07 16:00:00+00")`. */
function formatRange(range: string | null): string | null {
  const m = range?.match(/^[[(]"?([^",]+)"?,"?([^",)\]]+)"?[)\]]$/)
  if (!m) return null
  const start = new Date(m[1].replace(" ", "T"))
  const end = new Date(m[2].replace(" ", "T"))
  if (Number.isNaN(start.getTime())) return null
  const day = start.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
  const t = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
  return `${day} ${t(start)}–${t(end)}`
}

function AssignForm({ job, technicians, onDone }: { job: Job; technicians: Technician[]; onDone: () => void }) {
  // Explicit empty choice rather than defaulting to technicians[0]: the list may
  // not have loaded when the form mounts.
  const [technicianId, setTechnicianId] = useState(job.technician_id ?? "")
  const [date, setDate] = useState(() => localToday())
  const [startHour, setStartHour] = useState("09:00")
  const [endHour, setEndHour] = useState("11:00")
  const [error, setError] = useState<string | null>(null)

  const assign = useMutation({
    mutationFn: () => {
      if (!technicianId) throw new Error("Choose a technician")
      if (endHour <= startHour) throw new Error("End time must be after start time")
      return sendJson("/api/jobs", "POST", {
        jobId: job.job_id,
        technicianId,
        // Local wall-clock time converted to an absolute instant.
        startTime: new Date(`${date}T${startHour}:00`).toISOString(),
        endTime: new Date(`${date}T${endHour}:00`).toISOString(),
      })
    },
    onSuccess: () => {
      setError(null)
      onDone()
    },
    onError: (e: Error) => setError(e.message),
  })

  return (
    <div className="flex flex-wrap items-end gap-2 py-2">
      <select className={inputClass} value={technicianId} onChange={(e) => setTechnicianId(e.target.value)}>
        <option value="">Choose technician…</option>
        {technicians.map((t) => (
          <option key={t.technician_id} value={t.technician_id}>
            {t.full_name}
            {t.skills.length ? ` (${t.skills.join(", ")})` : ""}
          </option>
        ))}
      </select>
      <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
      <input type="time" className={inputClass} value={startHour} onChange={(e) => setStartHour(e.target.value)} />
      <span className="text-sm text-muted-foreground">to</span>
      <input type="time" className={inputClass} value={endHour} onChange={(e) => setEndHour(e.target.value)} />
      <Button size="sm" onClick={() => assign.mutate()} disabled={assign.isPending}>
        {assign.isPending ? "Saving…" : job.status === "SCHEDULED" ? "Reschedule" : "Assign"}
      </Button>
      {error && <p className="text-sm text-destructive w-full">{error}</p>}
    </div>
  )
}

function NewJobCard({ customers, onDone }: { customers: Customer[]; onDone: () => void }) {
  const [customerId, setCustomerId] = useState("")
  const [jobType, setJobType] = useState("")
  const [priority, setPriority] = useState("STANDARD")
  const [description, setDescription] = useState("")
  const [error, setError] = useState<string | null>(null)

  const create = useMutation({
    mutationFn: () => {
      if (!customerId) throw new Error("Choose a customer")
      return sendJson("/api/jobs", "POST", { action: "create", customerId, jobType, priority, description })
    },
    onSuccess: () => {
      setCustomerId("")
      setJobType("")
      setPriority("STANDARD")
      setDescription("")
      setError(null)
      onDone()
    },
    onError: (e: Error) => setError(e.message),
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>New job</CardTitle>
        <CardDescription>
          Log a service request. It lands on the board as UNSCHEDULED, ready to assign. New caller? Add them on the
          Customers page first.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-3 sm:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault()
            create.mutate()
          }}
        >
          <label className="text-sm space-y-1 sm:col-span-2">
            <span className="text-muted-foreground">Customer *</span>
            <CustomerSelect customers={customers} value={customerId} onChange={setCustomerId} required />
          </label>
          <label className="text-sm space-y-1">
            <span className="text-muted-foreground">Job type *</span>
            <input
              required
              list="job-types"
              className={`${inputClass} w-full`}
              value={jobType}
              onChange={(e) => setJobType(e.target.value)}
            />
            <datalist id="job-types">
              <option value="AC Repair" />
              <option value="Furnace Repair" />
              <option value="Maintenance Tune-Up" />
              <option value="Installation Estimate" />
              <option value="Diagnostic" />
            </datalist>
          </label>
          <label className="text-sm space-y-1">
            <span className="text-muted-foreground">Priority</span>
            <select className={`${inputClass} w-full`} value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="EMERGENCY">Emergency</option>
              <option value="URGENT">Urgent</option>
              <option value="STANDARD">Standard</option>
              <option value="FLEXIBLE">Flexible</option>
            </select>
          </label>
          <label className="text-sm space-y-1 sm:col-span-4">
            <span className="text-muted-foreground">What&apos;s the problem?</span>
            <input className={`${inputClass} w-full`} value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <div className="sm:col-span-4 flex items-center gap-3">
            <Button type="submit" disabled={create.isPending}>
              {create.isPending ? "Saving…" : "Create job"}
            </Button>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

export default function DispatchBoardPage() {
  const queryClient = useQueryClient()
  const [assigningJobId, setAssigningJobId] = useState<string | null>(null)
  const [showNewJob, setShowNewJob] = useState(false)
  const [statusFilter, setStatusFilter] = useState("ACTIVE")
  const [rowError, setRowError] = useState<string | null>(null)

  // Technicians update job status from the field; poll so the board doesn't go stale.
  const jobsQuery = useQuery({ queryKey: ["jobs"], queryFn: () => fetchJson<Job[]>("/api/jobs"), refetchInterval: 30_000 })
  const techniciansQuery = useQuery({ queryKey: ["technicians"], queryFn: () => fetchJson<Technician[]>("/api/technicians") })
  const customersQuery = useQuery({
    queryKey: ["customers"],
    queryFn: () => fetchJson<Customer[]>("/api/customers"),
    enabled: showNewJob,
  })

  const refreshJobs = () => queryClient.invalidateQueries({ queryKey: ["jobs"] })

  const cancelJob = useMutation({
    mutationFn: (jobId: string) => sendJson("/api/jobs", "PATCH", { jobId, status: "CANCELLED" }),
    onSuccess: () => {
      setRowError(null)
      refreshJobs()
    },
    onError: (e: Error) => setRowError(e.message),
  })

  const technicians = techniciansQuery.data ?? []
  const [techFilter, setTechFilter] = useState("")
  const table = useTableControls(jobsQuery.data, {
    filter: (j) =>
      (statusFilter === "ALL" || (statusFilter === "ACTIVE" ? ACTIVE.includes(j.status) : j.status === statusFilter)) &&
      (!techFilter || (techFilter === "NONE" ? !j.technician_id : j.technician_id === techFilter)),
    search: (j) => [j.job_type, j.description, j.customer_name, j.address, j.technician_name, j.status, j.priority],
    sorters: {
      job: (j) => j.job_type,
      customer: (j) => j.customer_name,
      priority: (j) => PRIORITY_RANK[j.priority] ?? 9,
      status: (j) => j.status,
      technician: (j) => j.technician_name,
    },
    initialSort: { key: "priority", dir: "asc" },
  })
  const jobs = table.rows

  return (
    <main className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">Dispatch Board</h1><HelpLink slug="dispatch-board" /></div>
          <p className="text-sm text-muted-foreground">Log, assign, and reschedule service jobs.</p>
        </div>
        <Button variant={showNewJob ? "outline" : "default"} onClick={() => setShowNewJob(!showNewJob)}>
          {showNewJob ? "Close" : "New job"}
        </Button>
      </div>

      {jobsQuery.error && <p className="text-sm text-destructive">{(jobsQuery.error as Error).message}</p>}

      {showNewJob && (
        <NewJobCard
          customers={customersQuery.data ?? []}
          onDone={() => {
            setShowNewJob(false)
            refreshJobs()
          }}
        />
      )}

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
          <div>
            <CardTitle>Jobs</CardTitle>
            <CardDescription>Emergencies first. Assign unscheduled jobs; reschedule or cancel booked ones. Completed jobs are under the status filter.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {rowError && <p className="text-sm text-destructive mb-2">{rowError}</p>}
          <TableToolbar search={table.search} onSearch={table.setSearch} placeholder="Search jobs, customers, addresses…" shown={jobs.length} total={table.total}>
            <select aria-label="Status" className={inputClass} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              {STATUS_FILTERS.map((s) => (
                <option key={s} value={s}>
                  {s === "ACTIVE" ? "Active jobs" : s === "ALL" ? "All jobs" : s}
                </option>
              ))}
            </select>
            <FilterSelect
              label="Technician"
              value={techFilter}
              onChange={setTechFilter}
              options={[{ value: "NONE", label: "Unassigned" }, ...technicians.map((t) => ({ value: t.technician_id, label: t.full_name }))]}
            />
          </TableToolbar>
          <Table>
            <TableHeader>
              <TableRow>
                <SortableHead label="Job" sortKey="job" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Customer" sortKey="customer" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Priority" sortKey="priority" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Status" sortKey="status" sort={table.sort} onSort={table.toggleSort} />
                <SortableHead label="Technician" sortKey="technician" sort={table.sort} onSort={table.toggleSort} />
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.map((job) => {
                const when = formatRange(job.time_range)
                const canSchedule = job.status === "UNSCHEDULED" || job.status === "SCHEDULED"
                const since = job.status === "SCHEDULED" ? null : currentSince(job.status, job.status_history)
                const steps = timeline(job.status_history).filter((e) => e.status !== job.status)
                return (
                  <Fragment key={job.job_id}>
                    <TableRow>
                      <TableCell>
                        <div className="font-medium">{job.job_type}</div>
                        <div className="text-xs text-muted-foreground">{job.address}</div>
                      </TableCell>
                      <TableCell>{job.customer_name}</TableCell>
                      <TableCell>
                        {job.priority === "EMERGENCY" ? (
                          <Badge className="bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200">EMERGENCY</Badge>
                        ) : (
                          job.priority
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge className={statusColor[job.status] ?? ""}>{job.status}</Badge>
                        {since && <div className="text-xs text-muted-foreground mt-1">{since}</div>}
                      </TableCell>
                      <TableCell>
                        <div>{job.technician_name ?? "—"}</div>
                        {when && <div className="text-xs text-muted-foreground">{when}</div>}
                        {steps.length > 0 && (
                          <div className="text-[11px] text-muted-foreground/80 mt-0.5">
                            {steps.map((e) => `${STATUS_LABEL[e.status] ?? e.status} ${shortTime(e.at)}`).join(" · ")}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap space-x-2">
                        {canSchedule && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setAssigningJobId(assigningJobId === job.job_id ? null : job.job_id)}
                          >
                            {assigningJobId === job.job_id ? "Close" : job.status === "SCHEDULED" ? "Reschedule" : "Assign"}
                          </Button>
                        )}
                        {canSchedule && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive"
                            disabled={cancelJob.isPending}
                            onClick={() => {
                              if (window.confirm(`Cancel ${job.job_type} for ${job.customer_name}?`)) cancelJob.mutate(job.job_id)
                            }}
                          >
                            Cancel job
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                    {assigningJobId === job.job_id && (
                      <TableRow>
                        <TableCell colSpan={6} className="bg-muted/50">
                          <AssignForm
                            job={job}
                            technicians={technicians}
                            onDone={() => {
                              setAssigningJobId(null)
                              refreshJobs()
                            }}
                          />
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                )
              })}
              {jobs.length === 0 && !jobsQuery.isLoading && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                    {table.search || techFilter ? noMatchText(table.total, "No jobs yet.") : "No jobs match this filter."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  )
}
