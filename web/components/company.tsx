"use client"

import { useQuery } from "@tanstack/react-query"

/** Company settings as returned by GET /api/settings (readable by every signed-in user). */
export interface CompanySettings {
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

export async function fetchCompany(): Promise<CompanySettings> {
  const res = await fetch("/api/settings")
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? "Failed to load company settings")
  return data
}

export function useCompany() {
  return useQuery({ queryKey: ["company"], queryFn: fetchCompany, staleTime: 5 * 60_000, retry: false })
}

/** "123 Main St, Suite 4, Springfield, IL 62701" from whichever parts are set. */
export function formatAddress(c: Pick<CompanySettings, "addressLine1" | "addressLine2" | "city" | "state" | "postalCode">): string {
  const cityLine = [c.city, [c.state, c.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ")
  return [c.addressLine1, c.addressLine2, cityLine].filter(Boolean).join(", ")
}
