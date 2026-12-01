import { describe, expect, it } from "vitest"
import { invoiceStatusFor } from "@/lib/payments"
import { computeTax } from "@/lib/tenant"
import { parseCompanyInput } from "@/lib/company-input"
import { HELP_ARTICLES } from "@/lib/help/articles"

describe("invoiceStatusFor", () => {
  it("is SENT with nothing paid", () => expect(invoiceStatusFor(100, 0)).toBe("SENT"))
  it("is PARTIALLY_PAID with a balance left", () => expect(invoiceStatusFor(100, 40)).toBe("PARTIALLY_PAID"))
  it("is PAID when fully paid, tolerating float noise", () => {
    expect(invoiceStatusFor(100, 100)).toBe("PAID")
    expect(invoiceStatusFor(0.3, 0.1 + 0.2)).toBe("PAID")
  })
  it("goes back to SENT after the only payment is voided", () => expect(invoiceStatusFor(250, 0)).toBe("SENT"))
  it("goes back to DRAFT if it was never sent", () => expect(invoiceStatusFor(250, 0, false)).toBe("DRAFT"))
  it("is PAID even if never sent (paid on site)", () => expect(invoiceStatusFor(250, 250, false)).toBe("PAID"))
})

describe("computeTax", () => {
  it("rounds to cents", () => {
    expect(computeTax(100, 0.0825)).toBe(8.25)
    expect(computeTax(19.99, 0.07)).toBe(1.4)
  })
  it("is zero at a zero rate", () => expect(computeTax(500, 0)).toBe(0))
})

describe("parseCompanyInput", () => {
  it("requires a company name at setup", () => {
    expect(() => parseCompanyInput({}, true)).toThrow(/Company name/)
    expect(() => parseCompanyInput({ companyName: "  " }, true)).toThrow(/Company name/)
  })
  it("maps fields to columns", () => {
    const sets = Object.fromEntries(parseCompanyInput({ companyName: "Acme", taxRatePct: 8.25, paymentTermsDays: 15 }, true))
    expect(sets).toMatchObject({ company_name: "Acme", tax_rate_pct: 8.25, payment_terms_days: 15 })
  })
  it("rejects bad tax, terms, email and timezone", () => {
    expect(() => parseCompanyInput({ taxRatePct: 50 }, false)).toThrow(/Tax rate/)
    expect(() => parseCompanyInput({ paymentTermsDays: 1.5 }, false)).toThrow(/Payment terms/)
    expect(() => parseCompanyInput({ email: "nope" }, false)).toThrow(/Email/)
    expect(() => parseCompanyInput({ timezone: "Mars/Olympus" }, false)).toThrow(/timezone/)
  })
})

describe("help articles", () => {
  const slugs = new Set(HELP_ARTICLES.map((a) => a.slug))
  it("have unique slugs", () => expect(slugs.size).toBe(HELP_ARTICLES.length))
  it("only link to help articles that exist", () => {
    for (const a of HELP_ARTICLES) {
      for (const m of a.body.matchAll(/\]\(\/help\/([^)]+)\)/g)) {
        expect(slugs.has(m[1]), `${a.slug} links to missing /help/${m[1]}`).toBe(true)
      }
    }
  })
  it("cover every page that has a ? link", () => {
    for (const s of ["dispatch-board", "schedule", "customers", "agreements", "work-orders", "invoices-payments",
      "price-book", "dashboard", "users", "settings", "audit-log", "account"]) {
      expect(slugs.has(s), s).toBe(true)
    }
  })
})
