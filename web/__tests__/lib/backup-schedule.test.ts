import { describe, expect, it } from "vitest"
import { isDue, lastSlot, nextSlot, zonedTimeToUtc, RETRY_AFTER_MS, type BackupScheduleRule } from "@/lib/backup-schedule"

const TZ = "America/Chicago"
const at = (iso: string) => Date.parse(iso)
const daily: BackupScheduleRule = { enabled: true, frequency: "DAILY", timeOfDay: "02:30", dayOfWeek: 0 }

describe("zonedTimeToUtc", () => {
  it("converts winter (CST, -6) and summer (CDT, -5) wall times", () => {
    expect(new Date(zonedTimeToUtc(2026, 12, 1, 2, 30, TZ)).toISOString()).toBe("2026-12-01T08:30:00.000Z")
    expect(new Date(zonedTimeToUtc(2026, 7, 1, 2, 30, TZ)).toISOString()).toBe("2026-07-01T07:30:00.000Z")
  })
  it("moves a time skipped by spring-forward to just after the gap", () => {
    // 2027-03-14 02:30 doesn't exist in Chicago; 03:30 CDT = 08:30Z
    expect(new Date(zonedTimeToUtc(2027, 3, 14, 2, 30, TZ)).toISOString()).toBe("2027-03-14T08:30:00.000Z")
  })
  it("picks the first occurrence of a repeated fall-back time", () => {
    // 2026-11-01 01:30 happens twice; first is CDT = 06:30Z
    expect(new Date(zonedTimeToUtc(2026, 11, 1, 1, 30, TZ)).toISOString()).toBe("2026-11-01T06:30:00.000Z")
  })
})

describe("slots", () => {
  it("daily: last and next around the slot", () => {
    const now = at("2026-12-01T12:00:00Z") // 06:00 CST
    expect(new Date(lastSlot(daily, now, TZ)).toISOString()).toBe("2026-12-01T08:30:00.000Z")
    expect(new Date(nextSlot(daily, now, TZ)!).toISOString()).toBe("2026-12-02T08:30:00.000Z")
  })
  it("every 6 hours anchored to the time of day", () => {
    const rule: BackupScheduleRule = { ...daily, frequency: "EVERY_6_HOURS" } // 02:30, 08:30, 14:30, 20:30
    const now = at("2026-12-01T15:00:00Z") // 09:00 CST
    expect(new Date(lastSlot(rule, now, TZ)).toISOString()).toBe("2026-12-01T14:30:00.000Z")
    expect(new Date(nextSlot(rule, now, TZ)!).toISOString()).toBe("2026-12-01T20:30:00.000Z")
  })
  it("every 12 hours", () => {
    const rule: BackupScheduleRule = { ...daily, frequency: "EVERY_12_HOURS", timeOfDay: "23:00" } // 11:00, 23:00
    expect(new Date(nextSlot(rule, at("2026-12-01T12:00:00Z"), TZ)!).toISOString()).toBe("2026-12-01T17:00:00.000Z")
  })
  it("weekly on the chosen weekday", () => {
    const rule: BackupScheduleRule = { ...daily, frequency: "WEEKLY", dayOfWeek: 1, timeOfDay: "23:00" } // Monday 23:00
    const now = at("2026-12-02T12:00:00Z") // Wednesday
    expect(new Date(lastSlot(rule, now, TZ)).toISOString()).toBe("2026-12-01T05:00:00.000Z") // Mon 30 Nov 23:00 CST
    expect(new Date(nextSlot(rule, now, TZ)!).toISOString()).toBe("2026-12-08T05:00:00.000Z")
  })
  it("disabled schedule has no next run", () => {
    expect(nextSlot({ ...daily, enabled: false }, Date.now(), TZ)).toBeNull()
  })
})

describe("isDue", () => {
  const now = at("2026-12-01T12:00:00Z") // last slot 08:30Z
  it("is due when the last success predates the latest slot", () => {
    expect(isDue(daily, now, TZ, at("2026-11-30T08:31:00Z"), null)).toBe(true)
    expect(isDue(daily, now, TZ, null, null)).toBe(true)
  })
  it("is not due after a success for this slot", () => {
    expect(isDue(daily, now, TZ, at("2026-12-01T08:31:00Z"), at("2026-12-01T08:31:00Z"))).toBe(false)
  })
  it("retries a failure only after an hour", () => {
    expect(isDue(daily, now, TZ, null, now - 10 * 60_000)).toBe(false)
    expect(isDue(daily, now, TZ, null, now - RETRY_AFTER_MS - 1)).toBe(true)
  })
  it("never runs when disabled", () => {
    expect(isDue({ ...daily, enabled: false }, now, TZ, null, null)).toBe(false)
  })
})
