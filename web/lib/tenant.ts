/**
 * The company this install belongs to. Services Manager is single-tenant: one
 * `tenants` row marked `is_primary`, created by the first-run setup wizard and
 * edited on the Settings page. Cached in-process; `invalidateCompany()` after edits.
 */

import { queryPg } from "@/lib/db"

export interface Company {
  tenantId: string
  companyName: string
  legalName: string | null
  phone: string | null
  email: string | null
  addressLine1: string | null
  addressLine2: string | null
  city: string | null
  state: string | null
  postalCode: string | null
  taxRatePct: number
  paymentTermsDays: number
  invoiceFooter: string | null
  timezone: string
}

let cached: { value: Company | null; at: number } | null = null
const TTL_MS = 60_000

export const COMPANY_COLUMNS = `tenant_id, company_name, legal_name, phone, email, address_line1, address_line2,
  city, state, postal_code, tax_rate_pct, payment_terms_days, invoice_footer, timezone`

export function rowToCompany(r: Record<string, unknown>): Company {
  return {
    tenantId: r.tenant_id as string,
    companyName: r.company_name as string,
    legalName: (r.legal_name as string) ?? null,
    phone: (r.phone as string) ?? null,
    email: (r.email as string) ?? null,
    addressLine1: (r.address_line1 as string) ?? null,
    addressLine2: (r.address_line2 as string) ?? null,
    city: (r.city as string) ?? null,
    state: (r.state as string) ?? null,
    postalCode: (r.postal_code as string) ?? null,
    taxRatePct: Number(r.tax_rate_pct),
    paymentTermsDays: Number(r.payment_terms_days),
    invoiceFooter: (r.invoice_footer as string) ?? null,
    timezone: r.timezone as string,
  }
}

/** The company, or null before first-run setup has completed. */
export async function getCompany(): Promise<Company | null> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value
  const rows = await queryPg(`SELECT ${COMPANY_COLUMNS} FROM tenants WHERE is_primary LIMIT 1`)
  const value = rows[0] ? rowToCompany(rows[0]) : null
  // Don't cache "not set up yet" — setup must take effect immediately.
  cached = value ? { value, at: Date.now() } : null
  return value
}

export function invalidateCompany() {
  cached = null
}

export async function isSetupComplete(): Promise<boolean> {
  return (await getCompany()) !== null
}

/** Company tax rate as a fraction (e.g. 0.0825). */
export async function getTaxRate(): Promise<number> {
  return ((await getCompany())?.taxRatePct ?? 0) / 100
}

export const round2 = (n: number) => Math.round(n * 100) / 100

/** Tax on a subtotal at the given fractional rate, rounded to cents. */
export function computeTax(subtotal: number, rate: number): number {
  return round2(subtotal * rate)
}
