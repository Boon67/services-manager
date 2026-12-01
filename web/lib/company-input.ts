/** Validation for company settings input — shared by PATCH /api/settings and first-run setup. */

import { HttpError } from "@/lib/errors"
import type { Company } from "@/lib/tenant"

/** Editable fields → column name, max length (strings) or validator (numbers). */
const TEXT_FIELDS: Record<string, [string, number]> = {
  companyName: ["company_name", 120],
  legalName: ["legal_name", 160],
  phone: ["phone", 40],
  email: ["email", 160],
  addressLine1: ["address_line1", 160],
  addressLine2: ["address_line2", 160],
  city: ["city", 80],
  state: ["state", 40],
  postalCode: ["postal_code", 20],
  invoiceFooter: ["invoice_footer", 1000],
  timezone: ["timezone", 60],
}

export function publicCompany(c: Company) {
  const { tenantId: _tenantId, ...rest } = c
  return rest
}

/** Validate a settings payload into column/value pairs. Shared with first-run setup. */
export function parseCompanyInput(body: Record<string, unknown>, requireName: boolean): [string, unknown][] {
  const sets: [string, unknown][] = []
  for (const [key, [col, max]] of Object.entries(TEXT_FIELDS)) {
    if (body[key] === undefined) continue
    const v = body[key] === null ? "" : String(body[key]).trim()
    if (v.length > max) throw new HttpError(400, `${key} is too long (max ${max}).`)
    if (key === "companyName" && !v) throw new HttpError(400, "Company name is required.")
    if (key === "timezone" && v) {
      try { new Intl.DateTimeFormat("en-US", { timeZone: v }) } catch { throw new HttpError(400, "Unknown timezone.") }
    }
    if (key === "email" && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new HttpError(400, "Email address looks invalid.")
    sets.push([col, key === "timezone" ? v || "America/Chicago" : v || null])
  }
  if (requireName && !sets.some(([c]) => c === "company_name")) throw new HttpError(400, "Company name is required.")
  if (body.taxRatePct !== undefined) {
    const n = Number(body.taxRatePct)
    if (!Number.isFinite(n) || n < 0 || n > 30) throw new HttpError(400, "Tax rate must be between 0 and 30%.")
    sets.push(["tax_rate_pct", Math.round(n * 1000) / 1000])
  }
  if (body.paymentTermsDays !== undefined) {
    const n = Number(body.paymentTermsDays)
    if (!Number.isInteger(n) || n < 0 || n > 365) throw new HttpError(400, "Payment terms must be 0–365 days.")
    sets.push(["payment_terms_days", n])
  }
  return sets
}

