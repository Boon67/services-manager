export type PayableStatus = "DRAFT" | "SENT" | "PARTIALLY_PAID" | "PAID"

/**
 * Invoice status from its total, the sum of non-voided payments, and whether it
 * has been sent. Payment state wins (a draft paid on site is PAID), but with
 * nothing paid an unsent invoice stays DRAFT — "sent" is tracked by sent_at,
 * and the Ready-to-send queue keys on that, not on status.
 */
export function invoiceStatusFor(total: number, paid: number, sent = true): PayableStatus {
  const remaining = Math.round((total - paid) * 100) / 100
  if (remaining <= 0) return "PAID"
  if (paid > 0.005) return "PARTIALLY_PAID"
  return sent ? "SENT" : "DRAFT"
}
