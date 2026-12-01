/** GET /api/pricebook — list active price book items for the caller's tenant. */

import { queryPg } from "@/lib/db"
import { requireAppUser } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const user = await requireAppUser()
    const rows = await queryPg(
      `SELECT price_book_item_id, name, description, item_type, unit_price, taxable
       FROM price_book_items
       WHERE tenant_id = $1 AND is_active
       ORDER BY item_type, name`,
      [user.tenantId],
    )
    return Response.json(rows)
  } catch (e) {
    console.error("GET /api/pricebook error:", e)
    return Response.json({ error: e instanceof Error ? e.message : "Failed to load price book" }, { status: 500 })
  }
}
