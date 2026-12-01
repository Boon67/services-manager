"use client"

import { SearchSelect } from "@/components/search-select"

export interface CustomerOption {
  customer_id: string
  name: string
  address?: string | null
  primary_phone?: string | null
  email?: string | null
}

/** Customer picker: type part of a name, phone, email or address to find them. */
export function CustomerSelect({
  customers, value, onChange, className, id, required,
}: {
  customers: CustomerOption[]
  value: string
  onChange: (customerId: string) => void
  className?: string
  id?: string
  required?: boolean
}) {
  return (
    <SearchSelect
      id={id}
      className={className}
      required={required}
      ariaLabel="Customer"
      value={value}
      onChange={onChange}
      placeholder="Type a name, phone or address…"
      emptyText="No customer matches. Add new callers on the Customers page."
      options={customers.map((c) => ({
        value: c.customer_id,
        label: c.name,
        hint: [c.primary_phone, c.address].filter(Boolean).join(" · ") || null,
        keywords: [c.email, c.primary_phone?.replace(/\D/g, "")].filter(Boolean).join(" "),
      }))}
    />
  )
}
