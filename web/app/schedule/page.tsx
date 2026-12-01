"use client"

import { useMemo, useState, type CSSProperties } from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import {
  format, addDays, subDays, startOfWeek, endOfWeek, eachDayOfInterval, startOfMonth, endOfMonth,
  addWeeks, subWeeks, addMonths, subMonths, isSameDay, isSameMonth, parseISO,
} from "date-fns"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { HelpLink } from "@/components/help-link"

export const dynamic = "force-dynamic"

interface Appointment {
  appointment_id: string; job_id: string; technician_id: string
  start_time: string; end_time: string
  appointment_status: string; job_type: string; priority: string; job_status: string
  customer_name: string; address: string; technician_name: string
  equipment_type: string | null; equipment_manufacturer: string | null
}
interface UnassignedJob {
  job_id: string; job_type: string; priority: string; customer_name: string
  address: string; has_agreement: boolean; tier_name: string | null
}
interface AgreementVisit {
  visit_id: string; scheduled_month: string; visit_type: string
  customer_name: string; tier_name: string; agreement_number: string
}
interface Technician {
  technician_id: string; full_name: string; skills: string[]
}
interface ScheduleData {
  appointments: Appointment[]
  unassigned: UnassignedJob[]
  agreementVisits: AgreementVisit[]
  technicians: Technician[]
}

type View = "day" | "week" | "month"

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
  return data
}

const DAY_START_HOUR = 7
const DAY_END_HOUR = 18
const TOTAL_MINUTES = (DAY_END_HOUR - DAY_START_HOUR) * 60 // 660
const HOURS = Array.from({ length: DAY_END_HOUR - DAY_START_HOUR }, (_, i) => DAY_START_HOUR + i)
const HOUR_PX = 48
const GRID_HEIGHT = HOURS.length * HOUR_PX

const WEEK_OPTS = { weekStartsOn: 1 as const }

function priorityBg(priority: string) {
  if (priority === "EMERGENCY") return "bg-red-500"
  if (priority === "URGENT") return "bg-amber-500"
  return "bg-blue-500"
}

function priorityBadge(priority: string) {
  if (priority === "EMERGENCY") return "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200"
  if (priority === "URGENT") return "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
  return "bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-blue-200"
}

/** Agreement visits carry a month ("2026-11") or a date; normalize to a Date. */
function visitDate(v: AgreementVisit): Date {
  return parseISO(v.scheduled_month.length === 7 ? `${v.scheduled_month}-01` : v.scheduled_month)
}

function rangeFor(view: View, date: Date): { from: Date; to: Date } {
  if (view === "day") return { from: date, to: date }
  if (view === "week") return { from: startOfWeek(date, WEEK_OPTS), to: endOfWeek(date, WEEK_OPTS) }
  return { from: startOfWeek(startOfMonth(date), WEEK_OPTS), to: endOfWeek(endOfMonth(date), WEEK_OPTS) }
}

function blockStyle(a: Appointment): CSSProperties | null {
  const start = parseISO(a.start_time)
  const end = parseISO(a.end_time)
  const toMin = (d: Date) => (d.getHours() - DAY_START_HOUR) * 60 + d.getMinutes()
  const s = Math.max(0, toMin(start))
  const e = Math.min(TOTAL_MINUTES, toMin(end))
  if (e <= s) return null
  return { top: `${(s / TOTAL_MINUTES) * 100}%`, height: `${((e - s) / TOTAL_MINUTES) * 100}%` }
}

function DayView({ date, appointments, technicians }: { date: Date; appointments: Appointment[]; technicians: Technician[] }) {
  const dayAppts = appointments.filter((a) => isSameDay(parseISO(a.start_time), date))
  if (technicians.length === 0) return <p className="text-sm text-muted-foreground p-4">No technicians.</p>
  const hourLines = HOURS.map((h) => (
    <div key={h} className="border-t border-dashed border-border/60" style={{ height: HOUR_PX }} />
  ))
  return (
    <div
      className="flex flex-col gap-4 md:grid md:gap-0 md:[grid-template-columns:4rem_repeat(var(--cols),minmax(0,1fr))]"
      style={{ "--cols": technicians.length } as CSSProperties}
    >
      {/* Time gutter (desktop only) */}
      <div className="hidden md:block">
        <div className="h-8" />
        {HOURS.map((h) => (
          <div key={h} className="text-xs text-muted-foreground pr-2 text-right -translate-y-2" style={{ height: HOUR_PX }}>
            {format(new Date(2000, 0, 1, h), "h a")}
          </div>
        ))}
      </div>
      {technicians.map((t) => {
        const techAppts = dayAppts.filter((a) => a.technician_id === t.technician_id)
        return (
          <div key={t.technician_id} className="md:border-l">
            <div className="h-8 px-2 text-sm font-medium truncate flex items-center">{t.full_name}</div>
            <div className="flex">
              {/* Mobile time labels */}
              <div className="md:hidden w-12 shrink-0">
                {HOURS.map((h) => (
                  <div key={h} className="text-xs text-muted-foreground" style={{ height: HOUR_PX }}>
                    {format(new Date(2000, 0, 1, h), "h a")}
                  </div>
                ))}
              </div>
              <div className="relative flex-1" style={{ height: GRID_HEIGHT }}>
                {hourLines}
                {techAppts.map((a) => {
                  const style = blockStyle(a)
                  if (!style) return null
                  return (
                    <div
                      key={a.appointment_id}
                      className={`absolute inset-x-1 rounded-md px-2 py-1 text-xs text-white overflow-hidden shadow-sm ${priorityBg(a.priority)}`}
                      style={style}
                      title={`${a.job_type} — ${a.customer_name}\n${a.address}\n${format(parseISO(a.start_time), "h:mm a")}–${format(parseISO(a.end_time), "h:mm a")}`}
                    >
                      <div className="font-semibold truncate">{a.job_type}</div>
                      <div className="truncate opacity-90">{a.customer_name}</div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function WeekView({ date, appointments, technicians, onPick }: {
  date: Date; appointments: Appointment[]; technicians: Technician[]; onPick: (d: Date) => void
}) {
  const days = eachDayOfInterval({ start: startOfWeek(date, WEEK_OPTS), end: endOfWeek(date, WEEK_OPTS) })
  const today = new Date()
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[640px]" style={{ gridTemplateColumns: "10rem repeat(7, minmax(0, 1fr))" }}>
        <div />
        {days.map((d) => (
          <div key={d.toISOString()} className={`text-center text-xs font-medium py-2 ${isSameDay(d, today) ? "text-primary" : "text-muted-foreground"}`}>
            {format(d, "EEE d")}
          </div>
        ))}
        {technicians.map((t) => (
          <div key={t.technician_id} className="contents">
            <div className="text-sm truncate py-3 pr-2 border-t">{t.full_name}</div>
            {days.map((d) => {
              const cellAppts = appointments.filter((a) => a.technician_id === t.technician_id && isSameDay(parseISO(a.start_time), d))
              const urgent = cellAppts.find((a) => a.priority === "EMERGENCY") ?? cellAppts.find((a) => a.priority === "URGENT")
              return (
                <button
                  key={d.toISOString()}
                  onClick={() => onPick(d)}
                  className="border-t border-l flex items-center justify-center py-3 hover:bg-accent transition-colors"
                  aria-label={`${t.full_name} ${format(d, "PPP")}: ${cellAppts.length} appointments`}
                >
                  {cellAppts.length > 0 ? (
                    <span className={`inline-flex h-6 min-w-6 px-1.5 items-center justify-center rounded-full text-xs font-semibold text-white ${priorityBg(urgent?.priority ?? "")}`}>
                      {cellAppts.length}
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground/50">·</span>
                  )}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}

function MonthView({ date, appointments, visits, onPick }: {
  date: Date; appointments: Appointment[]; visits: AgreementVisit[]; onPick: (d: Date) => void
}) {
  const { from, to } = rangeFor("month", date)
  const days = eachDayOfInterval({ start: from, end: to })
  const today = new Date()
  return (
    <div className="grid grid-cols-7 border-l border-t">
      {days.slice(0, 7).map((d) => (
        <div key={`h-${d.toISOString()}`} className="text-center text-xs font-medium text-muted-foreground py-2 border-r border-b">
          {format(d, "EEE")}
        </div>
      ))}
      {days.map((d) => {
        const count = appointments.filter((a) => isSameDay(parseISO(a.start_time), d)).length
        const hasVisit = visits.some((v) => isSameDay(visitDate(v), d))
        return (
          <button
            key={d.toISOString()}
            onClick={() => onPick(d)}
            className={`relative h-20 p-1.5 text-left border-r border-b hover:bg-accent transition-colors ${isSameMonth(d, date) ? "" : "text-muted-foreground/50"}`}
          >
            <span className={`text-xs ${isSameDay(d, today) ? "rounded-full bg-primary text-primary-foreground px-1.5 py-0.5" : ""}`}>
              {format(d, "d")}
            </span>
            {hasVisit && <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-amber-500" title="Agreement visits due" />}
            {count > 0 && (
              <div className="mt-2 text-xs font-medium text-blue-600 dark:text-blue-400">
                {count} appt{count === 1 ? "" : "s"}
              </div>
            )}
          </button>
        )
      })}
    </div>
  )
}

function UnassignedPanel({ jobs }: { jobs: UnassignedJob[] }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Unassigned ({jobs.length})</CardTitle></CardHeader>
      <CardContent className="space-y-2 max-h-96 overflow-y-auto">
        {jobs.length === 0 && <p className="text-sm text-muted-foreground">All jobs are assigned.</p>}
        {jobs.map((j) => (
          <div
            key={j.job_id}
            className={`rounded-md border p-3 flex items-start justify-between gap-2 ${j.priority === "EMERGENCY" ? "border-red-500 bg-red-50 dark:bg-red-950/40" : ""}`}
          >
            <div className="min-w-0">
              <div className="text-sm font-medium truncate">{j.job_type}</div>
              <div className="text-xs text-muted-foreground truncate">{j.customer_name} · {j.address}</div>
              <div className="flex flex-wrap gap-1 mt-1.5">
                <Badge variant="outline" className={priorityBadge(j.priority)}>{j.priority}</Badge>
                {j.has_agreement && <Badge variant="secondary">{j.tier_name ?? "Agreement"}</Badge>}
              </div>
            </div>
            <Button asChild variant="link" size="sm" className="shrink-0">
              <Link href="/">Assign</Link>
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

function VisitsPanel({ visits }: { visits: AgreementVisit[] }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Agreement Visits Due ({visits.length})</CardTitle></CardHeader>
      <CardContent className="space-y-2 max-h-96 overflow-y-auto">
        {visits.length === 0 && <p className="text-sm text-muted-foreground">No visits due in this range.</p>}
        {visits.map((v) => (
          <div key={v.visit_id} className="rounded-md border p-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-sm font-medium truncate">{v.customer_name}</div>
              <div className="text-xs text-muted-foreground truncate">
                {v.visit_type} · #{v.agreement_number} · {format(visitDate(v), "MMM yyyy")}
              </div>
            </div>
            <Badge className="bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200 shrink-0" variant="outline">
              {v.tier_name}
            </Badge>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

function ScheduleSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-8 w-full" />
      {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}
    </div>
  )
}

export default function SchedulePage() {
  const [view, setView] = useState<View>("day")
  const [date, setDate] = useState(() => new Date())
  const [techFilter, setTechFilter] = useState("ALL")

  const { from, to } = rangeFor(view, date)
  const fromStr = format(from, "yyyy-MM-dd")
  const toStr = format(to, "yyyy-MM-dd")

  const query = useQuery({
    queryKey: ["schedule", fromStr, toStr],
    queryFn: () => fetchJson<ScheduleData>(`/api/schedule?from=${fromStr}&to=${toStr}`),
  })

  const allTechs = useMemo(() => query.data?.technicians ?? [], [query.data])
  const technicians = techFilter === "ALL" ? allTechs : allTechs.filter((t) => t.technician_id === techFilter)
  const appointments = (query.data?.appointments ?? []).filter((a) => techFilter === "ALL" || a.technician_id === techFilter)
  const visits = query.data?.agreementVisits ?? []
  const unassigned = query.data?.unassigned ?? []

  function step(dir: 1 | -1) {
    setDate((d) => {
      if (view === "day") return dir === 1 ? addDays(d, 1) : subDays(d, 1)
      if (view === "week") return dir === 1 ? addWeeks(d, 1) : subWeeks(d, 1)
      return dir === 1 ? addMonths(d, 1) : subMonths(d, 1)
    })
  }

  function openDay(d: Date) {
    setDate(d)
    setView("day")
  }

  const label =
    view === "day" ? format(date, "EEE, MMM d, yyyy")
    : view === "week" ? `${format(from, "MMM d")} – ${format(to, "MMM d, yyyy")}`
    : format(date, "MMMM yyyy")

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="space-y-3">
          <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">Schedule</h1><HelpLink slug="schedule" /></div>
          <div className="flex gap-1">
            {(["day", "week", "month"] as View[]).map((v) => (
              <Button key={v} size="sm" variant={view === v ? "default" : "outline"} onClick={() => setView(v)} className="capitalize">
                {v}
              </Button>
            ))}
          </div>
        </div>
        <div className="space-y-3 md:text-right">
          <div className="flex items-center gap-2 md:justify-end">
            <Button size="icon" variant="outline" onClick={() => step(-1)} aria-label="Previous">‹</Button>
            <span className="text-sm font-medium min-w-44 text-center">{label}</span>
            <Button size="icon" variant="outline" onClick={() => step(1)} aria-label="Next">›</Button>
            <Button size="sm" variant="ghost" onClick={() => setDate(new Date())}>Today</Button>
          </div>
          <label className="flex items-center gap-2 text-sm md:justify-end">
            Filter:
            <select className="border rounded-md h-9 px-2 text-sm bg-background" value={techFilter} onChange={(e) => setTechFilter(e.target.value)}>
              <option value="ALL">All techs</option>
              {allTechs.map((t) => <option key={t.technician_id} value={t.technician_id}>{t.full_name}</option>)}
            </select>
          </label>
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          {query.isLoading && <ScheduleSkeleton />}
          {query.error && <p className="text-sm text-destructive">Failed to load schedule: {(query.error as Error).message}</p>}
          {query.data && view === "day" && <DayView date={date} appointments={appointments} technicians={technicians} />}
          {query.data && view === "week" && <WeekView date={date} appointments={appointments} technicians={technicians} onPick={openDay} />}
          {query.data && view === "month" && <MonthView date={date} appointments={appointments} visits={visits} onPick={openDay} />}
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        {query.isLoading ? (
          <>
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-48 w-full" />
          </>
        ) : (
          <>
            <UnassignedPanel jobs={unassigned} />
            <VisitsPanel visits={visits} />
          </>
        )}
      </div>
    </div>
  )
}
