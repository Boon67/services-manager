/** Invoice status from its total and the sum of non-voided payments. */
export function invoiceStatusFor(total: number, paid: number): "SENT" | "PARTIALLY_PAID" | "PAID" {
  const remaining = Math.round((total - paid) * 100) / 100
  if (remaining <= 0) return "PAID"
  if (paid > 0.005) return "PARTIALLY_PAID"
  return "SENT"
}
