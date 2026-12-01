/**
 * PATCH /api/pricebook/:id — office manager / owner.
 * { name?, description?, itemType?, unitPrice?, taxable?, isActive? }
 * Existing work orders and invoices keep the price they were created with.
 */

import { queryPg } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { str, num, oneOf, bool, assignments } from "@/lib/validate"

export const dynamic = "force-dynamic"

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const { id } = await params
    const b = await req.json().catch(() => ({}))
    const set = assignments([
      ["name", b.name === undefined ? undefined : str(b.name, "Name", { required: true, max: 120 })],
      ["description", b.description === undefined ? undefined : str(b.description, "Description", { max: 500 })],
      ["item_type", b.itemType === undefined ? undefined : oneOf(b.itemType, "Type", ["LABOR", "PART", "FLAT_RATE"] as const, { required: true })],
      ["unit_price", b.unitPrice === undefined ? undefined : num(b.unitPrice, "Price", { required: true, min: 0, max: 1_000_000 })],
      ["taxable", b.taxable === undefined ? undefined : bool(b.taxable)],
      ["is_active", b.isActive === undefined ? undefined : bool(b.isActive)],
    ], 3)
    if (!set.values.length) return Response.json({ error: "Nothing to update." }, { status: 400 })
    const rows = await queryPg(
      `UPDATE price_book_items SET ${set.sql} WHERE price_book_item_id = $1 AND tenant_id = $2 RETURNING price_book_item_id`,
      [id, user.tenantId, ...set.values],
    )
    if (!rows[0]) return Response.json({ error: "Item not found" }, { status: 404 })
    await logAudit(user, { action: "pricebook.update", entityType: "price_book_item", entityId: id, details: b })
    return Response.json({ ok: true })
  } catch (e) {
    return handleRouteError(e, "PATCH /api/pricebook/[id]", "Failed to update item")
  }
}
