import { describe, expect, it } from "vitest"
import { evaluateHealth, type HealthFacts } from "@/lib/health"

const NOW = Date.parse("2026-12-01T15:00:00Z")
const H = 3600_000

function facts(over: Partial<HealthFacts> = {}): HealthFacts {
  return {
    now: NOW,
    schedule: { enabled: true, frequency: "DAILY", lastStatus: "OK", lastError: null },
    lastOkBackupAt: NOW - 10 * H,
    offsite: { enabled: true, configured: true, frequency: "EVERY_BACKUP", lastStatus: "OK", lastError: null, lastSuccessAt: NOW - 10 * H },
    emailReady: true,
    disk: { freeBytes: 100e9, totalBytes: 200e9 },
    ...over,
  }
}
const keys = (f: HealthFacts) => evaluateHealth(f).map((p) => `${p.level}:${p.key}`)

describe("evaluateHealth", () => {
  it("is quiet when everything works", () => expect(keys(facts())).toEqual([]))

  it("flags stale daily backups after ~38h", () => {
    expect(keys(facts({ lastOkBackupAt: NOW - 30 * H }))).toEqual([])
    expect(keys(facts({ lastOkBackupAt: NOW - 40 * H }))).toEqual(["error:backup.stale"])
  })
  it("flags no backup ever", () => expect(keys(facts({ lastOkBackupAt: null }))).toEqual(["error:backup.stale"]))
  it("uses the schedule's period", () => {
    const six = facts({ schedule: { enabled: true, frequency: "EVERY_6_HOURS", lastStatus: "OK", lastError: null }, lastOkBackupAt: NOW - 12 * H })
    expect(keys(six)).toEqual(["error:backup.stale"])
  })
  it("one failed run is a warning while backups are still recent", () => {
    expect(keys(facts({ schedule: { enabled: true, frequency: "DAILY", lastStatus: "FAILED", lastError: "disk" } }))).toEqual(["warning:backup.failed"])
  })
  it("warns when backups are off", () => {
    expect(keys(facts({ schedule: { enabled: false, frequency: "DAILY", lastStatus: null, lastError: null } }))).toEqual(["warning:backup.disabled"])
  })

  it("warns when there's no offsite copy", () => {
    expect(keys(facts({ offsite: { ...facts().offsite, enabled: false } }))).toEqual(["warning:offsite.off"])
  })
  it("errors when offsite copies stop", () => {
    expect(keys(facts({ offsite: { ...facts().offsite, lastSuccessAt: NOW - 3 * 24 * H, lastStatus: "FAILED", lastError: "403" } }))).toEqual(["error:offsite.stale"])
  })
  it("weekly offsite allows 8 days", () => {
    expect(keys(facts({ offsite: { ...facts().offsite, frequency: "WEEKLY", lastSuccessAt: NOW - 7 * 24 * H } }))).toEqual([])
  })

  it("warns when email isn't set up", () => expect(keys(facts({ emailReady: false }))).toEqual(["warning:email.off"]))

  it("disk thresholds", () => {
    expect(keys(facts({ disk: { freeBytes: 4e9, totalBytes: 200e9 } }))).toEqual(["warning:disk.low"])
    expect(keys(facts({ disk: { freeBytes: 15e9, totalBytes: 200e9 } }))).toEqual(["warning:disk.low"]) // 7.5%
    expect(keys(facts({ disk: { freeBytes: 0.8e9, totalBytes: 200e9 } }))).toEqual(["error:disk.critical"])
    expect(keys(facts({ disk: { freeBytes: 3e9, totalBytes: 200e9 } }))).toEqual(["error:disk.critical"]) // 1.5%
    expect(keys(facts({ disk: null }))).toEqual([])
  })
})
