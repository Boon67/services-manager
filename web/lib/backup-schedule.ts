/**
 * Backup schedule math, in the company's time zone. Pure functions (no I/O) so
 * they're unit-testable, including across daylight-saving changes.
 *
 * Slots are wall-clock times: DAILY at time_of_day, WEEKLY on day_of_week at
 * time_of_day, EVERY_6/12_HOURS at time_of_day and every N hours after it
 * (e.g. 02:30 every 6 h → 02:30, 08:30, 14:30, 20:30).
 */

export type BackupFrequency = "EVERY_6_HOURS" | "EVERY_12_HOURS" | "DAILY" | "WEEKLY"
export const BACKUP_FREQUENCIES: BackupFrequency[] = ["EVERY_6_HOURS", "EVERY_12_HOURS", "DAILY", "WEEKLY"]

export interface BackupScheduleRule {
  enabled: boolean
  frequency: BackupFrequency
  /** "HH:MM" (seconds ignored) */
  timeOfDay: string
  /** 0 = Sunday … 6 = Saturday; WEEKLY only */
  dayOfWeek: number
}

/** If a scheduled backup failed, try again on the next timer tick after this long. */
export const RETRY_AFTER_MS = 60 * 60 * 1000

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

interface LocalParts { year: number; month: number; day: number; hour: number; minute: number; weekday: number }

function localParts(t: number, timeZone: string): LocalParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", weekday: "short",
  }).formatToParts(new Date(t))
  const get = (type: string) => parts.find((p) => p.type === type)!.value
  return {
    year: Number(get("year")), month: Number(get("month")), day: Number(get("day")),
    hour: Number(get("hour")), minute: Number(get("minute")), weekday: WEEKDAYS.indexOf(get("weekday")),
  }
}

/** Offset of `timeZone` from UTC at instant t, in ms (e.g. Chicago in winter = -6h). */
function offsetMs(t: number, timeZone: string): number {
  const p = localParts(t, timeZone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
  return asUtc - Math.floor(t / 60_000) * 60_000
}

/**
 * UTC instant for a wall-clock time in `timeZone`. For a time skipped by a
 * spring-forward change it lands just after the gap; for a repeated
 * fall-back time it picks the first occurrence.
 */
export function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute)
  // The offsets in force around this date (two at most, across a DST change).
  const offsets = [...new Set([-864e5, 0, 864e5].map((d) => offsetMs(guess + d, timeZone)))]
  const valid = offsets.map((o) => guess - o).filter((t) => offsetMs(t, timeZone) === guess - t)
  if (valid.length) return Math.min(...valid) // fall-back: first occurrence
  return guess - Math.min(...offsets)          // spring-forward gap: just after it
}

function parseTime(timeOfDay: string): [number, number] {
  const m = /^(\d{1,2}):(\d{2})/.exec(timeOfDay)
  if (!m) throw new Error(`Bad time of day: ${timeOfDay}`)
  return [Number(m[1]), Number(m[2])]
}

/** Every slot on local dates from 8 days before to 8 days after `now`, sorted. */
function candidateSlots(rule: BackupScheduleRule, now: number, timeZone: string): number[] {
  const [h, mi] = parseTime(rule.timeOfDay)
  const today = localParts(now, timeZone)
  const slots: number[] = []
  for (let offset = -8; offset <= 8; offset++) {
    const d = new Date(Date.UTC(today.year, today.month - 1, today.day + offset))
    const [y, mo, day, wd] = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCDay()]
    if (rule.frequency === "WEEKLY" && wd !== rule.dayOfWeek) continue
    const step = rule.frequency === "EVERY_6_HOURS" ? 6 : rule.frequency === "EVERY_12_HOURS" ? 12 : 24
    for (let hour = h % step; hour < 24; hour += step) slots.push(zonedTimeToUtc(y, mo, day, hour, mi, timeZone))
  }
  return [...new Set(slots)].sort((a, b) => a - b)
}

/** Most recent scheduled slot at or before `now`. */
export function lastSlot(rule: BackupScheduleRule, now: number, timeZone: string): number {
  return candidateSlots(rule, now, timeZone).filter((s) => s <= now).at(-1)!
}

/** Next scheduled slot strictly after `now`, or null when the schedule is off. */
export function nextSlot(rule: BackupScheduleRule, now: number, timeZone: string): number | null {
  if (!rule.enabled) return null
  return candidateSlots(rule, now, timeZone).find((s) => s > now) ?? null
}

/**
 * Should the scheduler run a backup now? Yes when enabled and the last
 * successful scheduled backup is older than the latest slot — unless an attempt
 * was made within the last hour (so a failing backup retries hourly, not every tick).
 */
export function isDue(
  rule: BackupScheduleRule,
  now: number,
  timeZone: string,
  lastSuccessAt: number | null,
  lastAttemptAt: number | null,
): boolean {
  if (!rule.enabled) return false
  const slot = lastSlot(rule, now, timeZone)
  if (lastSuccessAt !== null && lastSuccessAt >= slot) return false
  if (lastAttemptAt !== null && lastAttemptAt >= slot && now - lastAttemptAt < RETRY_AFTER_MS) return false
  return true
}

/** Human description, e.g. "Every day at 02:30" / "Every Monday at 23:00". */
export function describeSchedule(rule: BackupScheduleRule): string {
  if (!rule.enabled) return "Off"
  const t = rule.timeOfDay.slice(0, 5)
  switch (rule.frequency) {
    case "EVERY_6_HOURS": return `Every 6 hours, starting ${t}`
    case "EVERY_12_HOURS": return `Every 12 hours, starting ${t}`
    case "DAILY": return `Every day at ${t}`
    case "WEEKLY": return `Every ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][rule.dayOfWeek]} at ${t}`
  }
}
