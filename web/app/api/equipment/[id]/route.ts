/** PATCH /api/equipment/:id — update a unit (any role). isActive=false retires it (replaced/removed). */

import { queryPg } from "@/lib/db"
import { requireAppUser } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { assignments } from "@/lib/validate"
import { equipmentFields } from "@/lib/equipment-input"

export const dynamic = "force-dynamic"

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    const { id } = await params
    const b = await req.json().catch(() => ({}))
    const set = assignments(equipmentFields(b, false), 3)
    if (!set.values.length) return Response.json({ error: "Nothing to update." }, { status: 400 })
    const rows = await queryPg(
      `UPDATE equipment SET ${set.sql}, updated_at = now() WHERE equipment_id = $1 AND tenant_id = $2 RETURNING equipment_id`,
      [id, user.tenantId, ...set.values],
    )
    if (!rows[0]) return Response.json({ error: "Equipment not found" }, { status: 404 })
    await logAudit(user, { action: b.isActive === false ? "equipment.retire" : "equipment.update", entityType: "equipment", entityId: id })
    return Response.json({ ok: true })
  } catch (e) {
    return handleRouteError(e, "PATCH /api/equipment/[id]", "Failed to update equipment")
  }
}
