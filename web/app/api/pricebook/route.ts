/**
 * Price book.
 *   GET  /api/pricebook          — active items (everyone; technicians build work orders from these)
 *   GET  /api/pricebook?all=1    — include inactive items (office manager / owner)
 *   POST /api/pricebook          — { name, description?, itemType, unitPrice, taxable? } (office manager / owner)
 */

import { queryPg } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { str, num, oneOf, bool } from "@/lib/validate"

export const dynamic = "force-dynamic"

const ITEM_TYPES = ["LABOR", "PART", "FLAT_RATE"] as const

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    const all = new URL(req.url).searchParams.get("all") === "1"
    if (all) assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const rows = await queryPg(
      `SELECT price_book_item_id, name, description, item_type, unit_price, taxable, is_active
       FROM price_book_items
       WHERE tenant_id = $1 AND ($2 OR is_active)
       ORDER BY is_active DESC, item_type, name`,
      [user.tenantId, all],
    )
    return Response.json(rows)
  } catch (e) {
    return handleRouteError(e, "GET /api/pricebook", "Failed to load price book")
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const b = await req.json().catch(() => ({}))
    const name = str(b.name, "Name", { required: true, max: 120 })
    const description = str(b.description, "Description", { max: 500 })
    const itemType = oneOf(b.itemType, "Type", ITEM_TYPES, { required: true })
    const unitPrice = num(b.unitPrice, "Price", { required: true, min: 0, max: 1_000_000 })
    const taxable = bool(b.taxable) ?? true
    const rows = await queryPg<{ price_book_item_id: string }>(
      `INSERT INTO price_book_items (tenant_id, name, description, item_type, unit_price, taxable)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING price_book_item_id`,
      [user.tenantId, name, description, itemType, unitPrice, taxable],
    )
    await logAudit(user, { action: "pricebook.create", entityType: "price_book_item", entityId: rows[0].price_book_item_id, details: { name, itemType, unitPrice } })
    return Response.json(rows[0], { status: 201 })
  } catch (e) {
    return handleRouteError(e, "POST /api/pricebook", "Failed to add item")
  }
}
