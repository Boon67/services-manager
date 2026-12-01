/**
 * Shared line-item pricing for work orders and invoices.
 *
 * Pricing is computed server-side so the client can never set its own price:
 *   - A price-book line takes its price from `price_book_items`. The
 *     client-supplied unitPrice is ignored.
 *   - If the customer has an ACTIVE service agreement covering the service
 *     date, the tier's member discount applies to PART lines only. LABOR and
 *     FLAT_RATE lines always bill at list price.
 *   - Every priced line keeps a snapshot of list_price, discount_pct and
 *     agreement_id. A later price or tier change won't rewrite history.
 *
 * Tax uses a single company-wide rate (Settings → tax rate), passed in by the
 * caller, and applies only to taxable lines: a price-book line follows its
 * item's "Taxable" setting; ad-hoc lines are taxable. Per-jurisdiction tax
 * lookup is out of scope.
 *
 * The service date is a calendar day ("YYYY-MM-DD") in the company's timezone
 * — use `companyToday()` — so agreement coverage doesn't flip at UTC midnight.
 *
 * `query` is passed in rather than imported, so callers can run pricing inside
 * `withTransaction` (pass its `query`) or standalone (pass `queryPg`).
 */


import type { TxQuery } from "@/lib/db"
import { HttpError } from "@/lib/errors"
import { getCompany } from "@/lib/tenant"
import { todayIn } from "@/lib/dates"

export interface LineItemInput {
  priceBookItemId?: string
  description: string
  quantity: number
  unitPrice: number
}

export interface PricedLine {
  priceBookItemId: string | null
  description: string
  quantity: number
  listPrice: number
  discountPct: number
  unitPrice: number
  lineTotal: number
  agreementId: string | null
  taxable: boolean
}

export interface PricingResult {
  lines: PricedLine[]
  subtotal: number
  taxAmount: number
  total: number
  agreementId: string | null
  discountApplied: boolean
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Today's date in the company's timezone — the default service date. */
export async function companyToday(): Promise<string> {
  return todayIn((await getCompany())?.timezone ?? "America/Chicago")
}

/** Tax on the taxable lines only. */
export function taxFor(lines: { lineTotal: number; taxable: boolean }[], taxRate: number): number {
  const taxableSubtotal = lines.reduce((sum, l) => (l.taxable ? sum + l.lineTotal : sum), 0)
  return round2(taxableSubtotal * taxRate)
}

export async function priceLineItems(
  tenantId: string,
  customerId: string,
  serviceDate: string,
  items: LineItemInput[],
  query: TxQuery,
  taxRate = 0,
): Promise<PricingResult> {
  // 1-2. Find the agreement that covers the service date, plus its tier
  // discount. If somehow more than one overlaps, take the most recently
  // started one so the result is deterministic.
  const agreementRows = await query<{ agreement_id: string; discount_pct: string }>(
    `SELECT sa.agreement_id, t.discount_pct
     FROM service_agreements sa
     JOIN agreement_tiers t ON t.tier_id = sa.tier_id AND t.tenant_id = sa.tenant_id
     WHERE sa.tenant_id = $1
       AND sa.customer_id = $2
       AND sa.status = 'ACTIVE'
       AND $3::date BETWEEN sa.start_date AND sa.end_date
     ORDER BY sa.start_date DESC
     LIMIT 1`,
    [tenantId, customerId, serviceDate],
  )
  const agreement = agreementRows[0]
  const agreementId = agreement?.agreement_id ?? null
  // discount_pct is stored as a whole percent (0-100), e.g. 15.00 = 15% off.
  const tierDiscountPct = agreement ? Number(agreement.discount_pct) : 0

  // 3. Look up server-authoritative prices and item types for price-book lines.
  const ids = items.map((li) => li.priceBookItemId).filter((id): id is string => !!id)
  const priceRows = ids.length
    ? await query<{ price_book_item_id: string; unit_price: string; item_type: string; taxable: boolean }>(
        `SELECT price_book_item_id, unit_price, item_type, taxable FROM price_book_items
         WHERE tenant_id = $1 AND is_active AND price_book_item_id = ANY($2::uuid[])`,
        [tenantId, ids],
      )
    : []
  const catalog = new Map(
    priceRows.map((p) => [p.price_book_item_id, { unitPrice: Number(p.unit_price), itemType: p.item_type, taxable: p.taxable }]),
  )
  const missing = ids.find((id) => !catalog.has(id))
  if (missing) throw new HttpError(400, "A price book item on this order no longer exists or has been retired. Remove it and add a current item.")

  // 4. Price each line. Ad-hoc lines (no price-book item) have no item type,
  // so they never get the PART discount.
  let discountApplied = false
  const lines: PricedLine[] = items.map((li) => {
    const item = li.priceBookItemId ? catalog.get(li.priceBookItemId)! : null
    const listPrice = round2(item ? item.unitPrice : li.unitPrice)
    const discountPct = item?.itemType === "PART" ? tierDiscountPct : 0
    const unitPrice = round2(listPrice * (1 - discountPct / 100))
    if (discountPct > 0) discountApplied = true

    return {
      priceBookItemId: li.priceBookItemId ?? null,
      description: li.description.trim(),
      quantity: li.quantity,
      listPrice,
      discountPct,
      unitPrice,
      lineTotal: round2(li.quantity * unitPrice),
      agreementId,
      taxable: item ? item.taxable : true,
    }
  })

  // 5. Totals.
  const subtotal = round2(lines.reduce((sum, l) => sum + l.lineTotal, 0))
  const taxAmount = taxFor(lines, taxRate)
  const total = round2(subtotal + taxAmount)

  return { lines, subtotal, taxAmount, total, agreementId, discountApplied }
}
