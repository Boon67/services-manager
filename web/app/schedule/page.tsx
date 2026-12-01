"use client"

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type DragEvent } from "react"
import Link from "next/link"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  format, addDays, subDays, startOfWeek, endOfWeek, eachDayOfInterval, startOfMonth, endOfMonth,
  addWeeks, subWeeks, addMonths, subMonths, isSameDay, isSameMonth, parseISO, addMinutes, differenceInMinutes,
  setHours, setMinutes, startOfDay,
} from "date-fns"
import { fetchMe } from "@/components/user-menu"
import { currentSince, isDone, shortTime, STATUS_LABEL, timeline, timelineText, type StatusEvent } from "@/lib/job-timeline"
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
  equipment_type: string | null; equipment_manufacturer: string | null; equipment_model: string | null
  status_history: StatusEvent[] | null
  description: string | null; customer_id: string
  primary_phone: string | null; customer_email: string | null
  access_notes: string | null; hazard_notes: string | null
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

/*
 * Drag-and-drop scheduling (office roles only; POST /api/jobs does the work and
 * rejects double-bookings). Unassigned jobs and SCHEDULED appointments can be
 * dragged onto a technician's day (Week view) or a time in their column (Day view).
 */
const DND_TYPE = "application/x-sm-job"
const NEW_JOB_MINUTES = 120 // same default as the Dispatch Board's assign form
const SNAP_MINUTES = 15
const SEARCH_FROM_HOUR = 8
const SEARCH_STEP_MINUTES = 30

/** What's being dragged. `start` is set when moving an existing appointment. */
interface DragJob { jobId: string; durationMin: number; start?: string }
type DropFn = (drag: DragJob, technicianId: string, start: Date) => void

function startDrag(e: DragEvent, drag: DragJob) {
  e.dataTransfer.setData(DND_TYPE, JSON.stringify(drag))
  e.dataTransfer.effectAllowed = "move"
}

function readDrag(e: DragEvent): DragJob | null {
  try { return JSON.parse(e.dataTransfer.getData(DND_TYPE)) as DragJob } catch { return null }
}

/** Drop-target props: highlight while a job hovers, call `onDrop` with the dragged job. */
function useDropTarget(enabled: boolean, onDrop: (drag: DragJob, e: DragEvent<HTMLElement>) => void) {
  const [over, setOver] = useState(false)
  if (!enabled) return { over: false, props: {} }
  return {
    over,
    props: {
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (!e.dataTransfer.types.includes(DND_TYPE)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = "move"
        setOver(true)
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent<HTMLElement>) => {
        e.preventDefault()
        setOver(false)
        const drag = readDrag(e)
        if (drag) onDrop(drag, e)
      },
    },
  }
}

function apptDrag(a: Appointment): DragJob {
  return { jobId: a.job_id, durationMin: differenceInMinutes(parseISO(a.end_time), parseISO(a.start_time)), start: a.start_time }
}

/** Hover text: what, where, booked time, then when each status was reached. */
function apptTitle(a: Appointment, drag: boolean): string {
  const times = timelineText(a.status_history)
  return `${a.job_type} — ${a.customer_name}\n${a.address}\n${format(parseISO(a.start_time), "h:mm a")}–${format(parseISO(a.end_time), "h:mm a")}` +
    `${times ? `\n\n${times}` : ""}${drag ? "\n\nDrag to move" : ""}`
}

/** Status line on a block once work has begun ("En route since 8:52 AM", "Completed 11:40 AM"). */
const progressNote = (a: Appointment) =>
  a.job_status === "SCHEDULED" ? null : currentSince(a.job_status, a.status_history) ?? STATUS_LABEL[a.job_status] ?? a.job_status

/** Finished appointments stay on the calendar as a record, but dimmed so upcoming work stands out. */
const doneClass = (a: Appointment) => (isDone(a.job_status) ? "opacity-45 saturate-50" : "")

/** Only booked-but-not-started appointments can move (the API refuses the rest). */
const movable = (a: Appointment) => a.job_status === "SCHEDULED"

/** Earliest start on `day` from 8 AM, in 30-minute steps, that fits before 6 PM without overlapping `busy`. */
function firstFreeSlot(day: Date, durationMin: number, busy: Appointment[]): Date | null {
  const dayEnd = setHours(startOfDay(day), DAY_END_HOUR)
  for (let t = setHours(startOfDay(day), SEARCH_FROM_HOUR); addMinutes(t, durationMin) <= dayEnd; t = addMinutes(t, SEARCH_STEP_MINUTES)) {
    const end = addMinutes(t, durationMin)
    if (!busy.some((a) => parseISO(a.start_time) < end && parseISO(a.end_time) > t)) return t
  }
  return null
}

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

function DayColumn({ date, tech, appts, canDrag, onDrop, onOpen }: {
  date: Date; tech: Technician; appts: Appointment[]; canDrag: boolean; onDrop: DropFn; onOpen: (a: Appointment) => void
}) {
  // Drop position → start time, snapped to 15 minutes and kept inside working hours.
  const drop = useDropTarget(canDrag, (drag, e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const raw = ((e.clientY - rect.top) / rect.height) * TOTAL_MINUTES
    const latest = Math.max(0, TOTAL_MINUTES - drag.durationMin)
    const min = Math.min(latest, Math.max(0, Math.round(raw / SNAP_MINUTES) * SNAP_MINUTES))
    onDrop(drag, tech.technician_id, addMinutes(setHours(startOfDay(date), DAY_START_HOUR), min))
  })
  return (
    <div className="md:border-l">
      <div className="h-8 px-2 text-sm font-medium truncate flex items-center">{tech.full_name}</div>
      <div className="flex">
        {/* Mobile time labels */}
        <div className="md:hidden w-12 shrink-0">
          {HOURS.map((h) => (
            <div key={h} className="text-xs text-muted-foreground" style={{ height: HOUR_PX }}>
              {format(new Date(2000, 0, 1, h), "h a")}
            </div>
          ))}
        </div>
        <div className={`relative flex-1 transition-colors ${drop.over ? "bg-primary/10" : ""}`} style={{ height: GRID_HEIGHT }} {...drop.props}>
          {HOURS.map((h) => <div key={h} className="border-t border-dashed border-border/60" style={{ height: HOUR_PX }} />)}
          {appts.map((a) => {
            const style = blockStyle(a)
            if (!style) return null
            const drag = canDrag && movable(a)
            return (
              <div
                key={a.appointment_id}
                draggable={drag}
                onDragStart={drag ? (e) => startDrag(e, apptDrag(a)) : undefined}
                onClick={() => onOpen(a)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === "Enter") onOpen(a) }}
                className={`absolute inset-x-1 cursor-pointer rounded-md px-2 py-1 text-xs text-white overflow-hidden shadow-sm ${priorityBg(a.priority)} ${doneClass(a)} ${drag ? "cursor-grab active:cursor-grabbing" : ""}`}
                style={style}
                title={apptTitle(a, drag)}
              >
                <div className="font-semibold truncate">{isDone(a.job_status) && "✓ "}{a.job_type}</div>
                <div className="truncate opacity-90">{a.customer_name}</div>
                {progressNote(a) && <div className="truncate text-[11px] font-medium opacity-90">{progressNote(a)}</div>}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function DayView({ date, appointments, technicians, canDrag, onDrop, onOpen }: {
  date: Date; appointments: Appointment[]; technicians: Technician[]; canDrag: boolean; onDrop: DropFn; onOpen: (a: Appointment) => void
}) {
  const dayAppts = appointments.filter((a) => isSameDay(parseISO(a.start_time), date))
  if (technicians.length === 0) return <p className="text-sm text-muted-foreground p-4">No technicians.</p>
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
      {technicians.map((t) => (
        <DayColumn key={t.technician_id} date={date} tech={t} canDrag={canDrag} onDrop={onDrop} onOpen={onOpen}
          appts={dayAppts.filter((a) => a.technician_id === t.technician_id)} />
      ))}
    </div>
  )
}

function WeekCell({ day, tech, appts, canDrag, onDrop, onPick, onError, onOpen }: {
  day: Date; tech: Technician; appts: Appointment[]; canDrag: boolean; onDrop: DropFn
  onPick: (d: Date) => void; onError: (msg: string) => void; onOpen: (a: Appointment) => void
}) {
  // Moving keeps the appointment's time of day; a new job takes the first free slot.
  const drop = useDropTarget(canDrag, (drag) => {
    if (drag.start) {
      const s = parseISO(drag.start)
      onDrop(drag, tech.technician_id, setMinutes(setHours(startOfDay(day), s.getHours()), s.getMinutes()))
      return
    }
    const slot = firstFreeSlot(day, drag.durationMin, appts)
    if (slot) onDrop(drag, tech.technician_id, slot)
    else onError(`${tech.full_name} has no free ${drag.durationMin / 60}-hour slot on ${format(day, "EEE MMM d")}. Use Day view to pick a time.`)
  })
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onPick(day)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(day) } }}
      aria-label={`${tech.full_name} ${format(day, "PPP")}: ${appts.length} appointments`}
      className={`border-t border-l min-h-14 p-1 space-y-1 cursor-pointer transition-colors ${drop.over ? "bg-primary/10 ring-2 ring-inset ring-primary" : "hover:bg-accent"}`}
      {...drop.props}
    >
      {appts.length === 0 && <span className="block text-center text-xs text-muted-foreground/50 pt-3">·</span>}
      {appts.map((a) => {
        const drag = canDrag && movable(a)
        return (
          <div
            key={a.appointment_id}
            draggable={drag}
            onDragStart={drag ? (e) => { e.stopPropagation(); startDrag(e, apptDrag(a)) } : undefined}
            onClick={(e) => { e.stopPropagation(); onOpen(a) }}
            title={apptTitle(a, drag)}
            className={`rounded px-1.5 py-0.5 text-[11px] leading-tight text-white truncate hover:ring-2 hover:ring-foreground/40 ${priorityBg(a.priority)} ${doneClass(a)} ${drag ? "cursor-grab active:cursor-grabbing" : ""}`}
          >
            <span className="font-semibold">{isDone(a.job_status) ? "✓ " : ""}{format(parseISO(a.start_time), "h:mm")}</span>{" "}
            {a.job_status === "EN_ROUTE" || a.job_status === "IN_PROGRESS" ? <span className="font-semibold">[{STATUS_LABEL[a.job_status]}] </span> : null}
            {a.job_type}
          </div>
        )
      })}
    </div>
  )
}

function WeekView({ date, appointments, technicians, canDrag, onDrop, onPick, onError, onOpen }: {
  date: Date; appointments: Appointment[]; technicians: Technician[]; canDrag: boolean; onDrop: DropFn
  onPick: (d: Date) => void; onError: (msg: string) => void; onOpen: (a: Appointment) => void
}) {
  const days = eachDayOfInterval({ start: startOfWeek(date, WEEK_OPTS), end: endOfWeek(date, WEEK_OPTS) })
  const today = new Date()
  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[760px]" style={{ gridTemplateColumns: "10rem repeat(7, minmax(0, 1fr))" }}>
        <div />
        {days.map((d) => (
          <div key={d.toISOString()} className={`text-center text-xs font-medium py-2 ${isSameDay(d, today) ? "text-primary" : "text-muted-foreground"}`}>
            {format(d, "EEE d")}
          </div>
        ))}
        {technicians.map((t) => (
          <div key={t.technician_id} className="contents">
            <div className="text-sm truncate py-3 pr-2 border-t">{t.full_name}</div>
            {days.map((d) => (
              <WeekCell key={d.toISOString()} day={d} tech={t} canDrag={canDrag} onDrop={onDrop} onPick={onPick} onError={onError} onOpen={onOpen}
                appts={appointments
                  .filter((a) => a.technician_id === t.technician_id && isSameDay(parseISO(a.start_time), d))
                  .sort((x, y) => x.start_time.localeCompare(y.start_time))} />
            ))}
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

function UnassignedPanel({ jobs, canDrag, calendarDroppable }: { jobs: UnassignedJob[]; canDrag: boolean; calendarDroppable: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Unassigned ({jobs.length})</CardTitle>
        {canDrag && jobs.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {calendarDroppable ? "Drag a job onto a technician's day or time to book it." : "Switch to Day or Week view to drag jobs onto the calendar."}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-2 max-h-96 overflow-y-auto">
        {jobs.length === 0 && <p className="text-sm text-muted-foreground">All jobs are assigned.</p>}
        {jobs.map((j) => (
          <div
            key={j.job_id}
            draggable={canDrag}
            onDragStart={canDrag ? (e) => startDrag(e, { jobId: j.job_id, durationMin: NEW_JOB_MINUTES }) : undefined}
            className={`rounded-md border p-3 flex items-start justify-between gap-2 ${j.priority === "EMERGENCY" ? "border-red-500 bg-red-50 dark:bg-red-950/40" : ""} ${canDrag ? "cursor-grab active:cursor-grabbing" : ""}`}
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
              <Link href="/" title="Pick technician and time on the Dispatch Board">Assign</Link>
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}

/** Click-through panel for one appointment: who, where, how to reach them, and progress. */
function AppointmentDetails({ appt, onClose, onDayView }: { appt: Appointment; onClose: () => void; onDayView: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])
  const start = parseISO(appt.start_time)
  const equipment = [appt.equipment_manufacturer, appt.equipment_model, appt.equipment_type].filter(Boolean).join(" ")
  const steps = timeline(appt.status_history)
  const row = "grid grid-cols-[6rem_1fr] gap-2 text-sm"
  const label = "text-muted-foreground"
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30 print:hidden" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${appt.job_type} for ${appt.customer_name}`}
        className="h-full w-full max-w-md overflow-y-auto bg-background border-l shadow-xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{appt.job_type}</h2>
            <p className="text-sm text-muted-foreground">
              {format(start, "EEE, MMM d")} · {format(start, "h:mm a")}–{format(parseISO(appt.end_time), "h:mm a")} · {appt.technician_name}
            </p>
          </div>
          <Button size="icon" variant="ghost" aria-label="Close" onClick={onClose}>×</Button>
        </div>
        <div className="flex flex-wrap gap-1">
          <Badge variant="outline" className={priorityBadge(appt.priority)}>{appt.priority}</Badge>
          <Badge variant="secondary">{STATUS_LABEL[appt.job_status] ?? appt.job_status}</Badge>
        </div>

        {appt.hazard_notes && (
          <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 dark:bg-red-950/50 dark:text-red-100 dark:border-red-900">
            <span className="font-medium">Hazard:</span> {appt.hazard_notes}
          </div>
        )}

        <section className="space-y-2">
          <div className={row}><span className={label}>Customer</span>
            <Link href={`/customers/${appt.customer_id}`} className="font-medium hover:underline">{appt.customer_name}</Link></div>
          <div className={row}><span className={label}>Phone</span>
            {appt.primary_phone ? <a href={`tel:${appt.primary_phone.replace(/[^\d+]/g, "")}`} className="hover:underline">{appt.primary_phone}</a> : <span className={label}>—</span>}</div>
          {appt.customer_email && <div className={row}><span className={label}>Email</span>
            <a href={`mailto:${appt.customer_email}`} className="hover:underline break-all">{appt.customer_email}</a></div>}
          <div className={row}><span className={label}>Address</span>
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(appt.address)}`} target="_blank" rel="noopener noreferrer" className="hover:underline">{appt.address}</a></div>
          {appt.access_notes && <div className={row}><span className={label}>Access</span><span>{appt.access_notes}</span></div>}
        </section>

        {(appt.description || equipment) && (
          <section className="space-y-2 border-t pt-3">
            {appt.description && <div className={row}><span className={label}>Problem</span><span>{appt.description}</span></div>}
            {equipment && <div className={row}><span className={label}>Equipment</span><span>{equipment}</span></div>}
          </section>
        )}

        {steps.length > 0 && (
          <section className="border-t pt-3">
            <p className="text-sm font-medium mb-1">Progress</p>
            <ol className="space-y-1">
              {steps.map((e) => (
                <li key={e.status} className={row}><span className={label}>{STATUS_LABEL[e.status] ?? e.status}</span><span>{shortTime(e.at)}</span></li>
              ))}
            </ol>
          </section>
        )}

        <div className="flex flex-wrap gap-2 border-t pt-3">
          <Button size="sm" variant="outline" onClick={onDayView}>Open day</Button>
          <Button asChild size="sm" variant="outline"><Link href={`/customers/${appt.customer_id}`}>Customer record</Link></Button>
          <Button asChild size="sm" variant="outline"><Link href="/">Dispatch Board</Link></Button>
        </div>
      </aside>
    </div>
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
  const queryClient = useQueryClient()
  const [view, setView] = useState<View>("week")
  const [date, setDate] = useState(() => new Date())
  const [techFilter, setTechFilter] = useState("ALL")
  const [dropError, setDropError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false })
  // Same roles POST /api/jobs allows; technicians see the calendar read-only.
  const canDrag = me?.role === "DISPATCHER" || me?.role === "OFFICE_MANAGER" || me?.role === "OWNER"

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
  // Looked up by id so the panel shows fresh data after refetches (e.g. a status change).
  const opened = query.data?.appointments.find((a) => a.appointment_id === openId) ?? null
  const closeDetails = useCallback(() => setOpenId(null), [])

  const book = useMutation({
    mutationFn: async ({ drag, technicianId, start }: { drag: DragJob; technicianId: string; start: Date }) => {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jobId: drag.jobId, technicianId,
          startTime: start.toISOString(), endTime: addMinutes(start, drag.durationMin).toISOString(),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      return data
    },
    onMutate: () => setDropError(null),
    onError: (e: Error) => setDropError(e.message),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["schedule"] })
      queryClient.invalidateQueries({ queryKey: ["jobs"] })
    },
  })
  const onDrop: DropFn = (drag, technicianId, start) => {
    if (book.isPending) return
    // Dropped back where it already is: nothing to save.
    if (drag.start && parseISO(drag.start).getTime() === start.getTime() &&
      query.data?.appointments.some((a) => a.job_id === drag.jobId && a.technician_id === technicianId)) return
    book.mutate({ drag, technicianId, start })
  }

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
    <div className="space-y-4">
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
        <CardContent className="pt-4">
          {book.isPending && <p className="text-sm text-muted-foreground mb-2">Saving…</p>}
          {dropError && (
            <div role="alert" className="mb-3 flex items-start justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <span>{dropError}</span>
              <button type="button" aria-label="Dismiss" className="opacity-70 hover:opacity-100" onClick={() => setDropError(null)}>×</button>
            </div>
          )}
          {query.isLoading && <ScheduleSkeleton />}
          {query.error && <p className="text-sm text-destructive">Failed to load schedule: {(query.error as Error).message}</p>}
          {query.data && view === "day" && <DayView date={date} appointments={appointments} technicians={technicians} canDrag={canDrag} onDrop={onDrop} onOpen={(a) => setOpenId(a.appointment_id)} />}
          {query.data && view === "week" && <WeekView date={date} appointments={appointments} technicians={technicians} canDrag={canDrag} onDrop={onDrop} onPick={openDay} onError={setDropError} onOpen={(a) => setOpenId(a.appointment_id)} />}
          {query.data && view === "month" && <MonthView date={date} appointments={appointments} visits={visits} onPick={openDay} />}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        {query.isLoading ? (
          <>
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-48 w-full" />
          </>
        ) : (
          <>
            <UnassignedPanel jobs={unassigned} canDrag={canDrag} calendarDroppable={view !== "month"} />
            <VisitsPanel visits={visits} />
          </>
        )}
      </div>

      {opened && (
        <AppointmentDetails
          appt={opened}
          onClose={closeDetails}
          onDayView={() => { closeDetails(); openDay(parseISO(opened.start_time)) }}
        />
      )}
    </div>
  )
}
