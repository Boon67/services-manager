/**
 * When a job reached each status, from `status_history` on GET /api/jobs and
 * GET /api/schedule (latest time per status, from job_status_history).
 * Shared by the Dispatch Board and the Schedule calendar.
 */

import { format, isSameDay, parseISO } from "date-fns"

export interface StatusEvent { status: string; at: string }

/** Workflow order, so the timeline reads top-down even when times tie. */
const ORDER = ["SCHEDULED", "EN_ROUTE", "IN_PROGRESS", "COMPLETED", "INVOICED", "CANCELLED"]

export const STATUS_LABEL: Record<string, string> = {
  UNSCHEDULED: "Unscheduled", SCHEDULED: "Booked", EN_ROUTE: "En route", IN_PROGRESS: "Started",
  COMPLETED: "Completed", INVOICED: "Invoiced", CANCELLED: "Cancelled",
}

/** Finished work: shown dimmed on the calendar. */
export const isDone = (status: string) => status === "COMPLETED" || status === "INVOICED"

/** "8:52 AM" today, otherwise "Dec 3, 8:52 AM". */
export function shortTime(iso: string, now = new Date()): string {
  const d = parseISO(iso)
  return isSameDay(d, now) ? format(d, "h:mm a") : format(d, "MMM d, h:mm a")
}

/** Steps the job has reached, in workflow order (Unscheduled left out). */
export function timeline(history: StatusEvent[] | null | undefined): StatusEvent[] {
  return (history ?? [])
    .filter((e) => ORDER.includes(e.status))
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status))
}

/** "En route since 8:52 AM" for the job's current status, or null if unknown. */
export function currentSince(status: string, history: StatusEvent[] | null | undefined): string | null {
  const e = (history ?? []).find((h) => h.status === status)
  return e ? `${STATUS_LABEL[status] ?? status} ${isDone(status) ? "" : "since "}${shortTime(e.at)}` : null
}

/** One line per step for a tooltip: "En route: 8:52 AM". */
export function timelineText(history: StatusEvent[] | null | undefined): string {
  return timeline(history).map((e) => `${STATUS_LABEL[e.status] ?? e.status}: ${shortTime(e.at)}`).join("\n")
}
