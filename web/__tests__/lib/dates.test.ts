import { describe, expect, it } from "vitest"
import { addDays, addMonths, parseDay, reportRange, todayIn, weekday } from "@/lib/dates"
import { taxFor } from "@/lib/pricing"

describe("parseDay", () => {
  it("parses a DATE string as local midnight, not UTC", () => {
    const d = parseDay("2026-03-01")
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 2, 1, 0])
  })
})

describe("addMonths", () => {
  it("adds across a year boundary", () => expect(addMonths("2026-11-15", 3)).toBe("2027-02-15"))
  it("clamps to the end of a short month", () => expect(addMonths("2026-01-31", 1)).toBe("2026-02-28"))
  it("handles leap years", () => expect(addMonths("2028-01-31", 1)).toBe("2028-02-29"))
  it("goes backwards", () => expect(addMonths("2026-01-01", -1)).toBe("2025-12-01"))
  it("12-month term ends on the same day next year", () => expect(addMonths("2026-06-10", 12)).toBe("2027-06-10"))
})

describe("addDays / weekday", () => {
  it("crosses month ends", () => expect(addDays("2026-02-28", 1)).toBe("2026-03-01"))
  it("knows the weekday", () => expect(weekday("2026-12-01")).toBe(2)) // Tuesday
})

describe("todayIn", () => {
  // 2026-12-02 03:30 UTC is still Dec 1 in Chicago (UTC-6).
  const lateEvening = new Date("2026-12-02T03:30:00Z")
  it("uses the company timezone, not UTC", () => {
    expect(todayIn("America/Chicago", lateEvening)).toBe("2026-12-01")
    expect(todayIn("UTC", lateEvening)).toBe("2026-12-02")
  })
})

describe("reportRange", () => {
  it("this month", () => expect(reportRange("this_month", "2026-12-01")).toEqual({ from: "2026-12-01", to: "2026-12-31" }))
  it("last month across a year", () => expect(reportRange("last_month", "2026-01-15")).toEqual({ from: "2025-12-01", to: "2025-12-31" }))
  it("last month ending in February", () => expect(reportRange("last_month", "2028-03-31")).toEqual({ from: "2028-02-01", to: "2028-02-29" }))
  it("this week runs Monday to Sunday", () => {
    expect(reportRange("this_week", "2026-12-01")).toEqual({ from: "2026-11-30", to: "2026-12-06" })
    expect(reportRange("this_week", "2026-12-06")).toEqual({ from: "2026-11-30", to: "2026-12-06" }) // Sunday
  })
})

describe("taxFor", () => {
  it("taxes only taxable lines", () => {
    expect(taxFor([{ lineTotal: 100, taxable: true }, { lineTotal: 50, taxable: false }], 0.08)).toBe(8)
  })
  it("is zero when nothing is taxable", () => expect(taxFor([{ lineTotal: 99.99, taxable: false }], 0.0825)).toBe(0))
  it("rounds to cents", () => expect(taxFor([{ lineTotal: 10.01, taxable: true }], 0.0825)).toBe(0.83))
})
