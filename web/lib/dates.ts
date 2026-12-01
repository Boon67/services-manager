/**
 * Calendar-date helpers. Postgres DATE columns come back as "YYYY-MM-DD"
 * strings (see the type parser in lib/db.ts). `new Date("2026-03-01")` parses
 * as UTC midnight, which shows as the previous day anywhere west of UTC, so
 * always go through these helpers instead. Safe to import on client and server.
 */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})/

/** Parse "YYYY-MM-DD" (or a longer ISO string) as local midnight on that day. */
export function parseDay(value: string): Date {
  const m = DATE_RE.exec(value)
  if (!m) return new Date(value)
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
}

/** Display a DATE column value, e.g. "3/1/2026". Empty values show as "—". */
export function formatDay(value: string | null | undefined, opts?: Intl.DateTimeFormatOptions): string {
  if (!value) return "—"
  return parseDay(value).toLocaleDateString(undefined, opts)
}

/** Today's date in the given IANA timezone, as "YYYY-MM-DD". */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
}

/** Today in the browser's own timezone, as "YYYY-MM-DD" (for form defaults). */
export function localToday(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/**
 * Add whole months to a "YYYY-MM-DD" date. The day is clamped to the end of
 * the target month (Jan 31 + 1 month = Feb 28/29), not rolled into the next.
 */
export function addMonths(day: string, months: number): string {
  const m = DATE_RE.exec(day)
  if (!m) throw new Error(`Not a date: ${day}`)
  const total = Number(m[1]) * 12 + (Number(m[2]) - 1) + months
  const y = Math.floor(total / 12)
  const mo = total - y * 12
  const lastDay = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate()
  const d = Math.min(Number(m[3]), lastDay)
  return `${y}-${String(mo + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`
}

/** Add days to a "YYYY-MM-DD" date. */
export function addDays(day: string, days: number): string {
  const m = DATE_RE.exec(day)
  if (!m) throw new Error(`Not a date: ${day}`)
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days)).toISOString().slice(0, 10)
}

/** Day of week for a "YYYY-MM-DD" date, 0 = Sunday. */
export function weekday(day: string): number {
  return new Date(`${day.slice(0, 10)}T00:00:00Z`).getUTCDay()
}

/**
 * Report ranges (this_week, this_month, last_month) relative to `today`,
 * which should be the company's today in the company's timezone ("YYYY-MM-DD", inclusive). Weeks
 * run Monday–Sunday.
 */
export function reportRange(range: string, today: string): { from: string; to: string } {
  if (range === "this_week") {
    const from = addDays(today, -((weekday(today) + 6) % 7))
    return { from, to: addDays(from, 6) }
  }
  const monthStart = `${today.slice(0, 7)}-01`
  const offset = range === "last_month" ? -1 : 0
  const from = addMonths(monthStart, offset)
  return { from, to: addDays(addMonths(from, 1), -1) }
}
