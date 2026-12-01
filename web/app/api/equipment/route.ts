import { queryPg } from "@/lib/db"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, authErrorResponse } from "@/lib/auth"
import { logAudit } from "@/lib/audit"
import { HttpError } from "@/lib/errors"
import { equipmentFields } from "@/lib/equipment-input"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    const { searchParams } = new URL(req.url)
    const customerId = searchParams.get("customerId")
    const locationId = searchParams.get("locationId")

    const filters: string[] = ["e.tenant_id = $1", "e.is_active"]
    const params: unknown[] = [user.tenantId]
    if (customerId) { params.push(customerId); filters.push(`e.customer_id = $${params.length}`) }
    if (locationId) { params.push(locationId); filters.push(`e.location_id = $${params.length}`) }

    const rows = await queryPg(
      `SELECT e.*, sl.address, c.name AS customer_name,
              CASE WHEN e.warranty_expires >= CURRENT_DATE THEN true ELSE false END AS warranty_active
       FROM equipment e
       JOIN service_locations sl ON sl.location_id = e.location_id
       JOIN customers c ON c.customer_id = e.customer_id
       WHERE ${filters.join(" AND ")}
       ORDER BY c.name, e.install_date DESC`,
      params,
    )
    return Response.json(rows)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "GET /api/equipment", "Failed to load equipment")
  }
}

/** POST /api/equipment — add a unit at a service location. Any role (technicians record units on site). */
export async function POST(req: Request) {
  try {
    const user = await requireAppUser()
    const b = await req.json().catch(() => ({}))
    if (typeof b.locationId !== "string") throw new HttpError(400, "locationId is required.")
    const loc = await queryPg<{ customer_id: string }>(
      "SELECT customer_id FROM service_locations WHERE location_id = $1 AND tenant_id = $2",
      [b.locationId, user.tenantId],
    )
    if (!loc[0]) throw new HttpError(404, "Service location not found.")
    const fields = equipmentFields(b, true).filter(([, v]) => v !== undefined)
    const cols = ["tenant_id", "location_id", "customer_id", ...fields.map(([c]) => c)]
    const vals = [user.tenantId, b.locationId, loc[0].customer_id, ...fields.map(([, v]) => v)]
    const rows = await queryPg<{ equipment_id: string }>(
      `INSERT INTO equipment (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING equipment_id`,
      vals,
    )
    await logAudit(user, { action: "equipment.create", entityType: "equipment", entityId: rows[0].equipment_id, details: { customerId: loc[0].customer_id, type: b.equipmentType } })
    return Response.json(rows[0], { status: 201 })
  } catch (e) {
    return handleRouteError(e, "POST /api/equipment", "Failed to add equipment")
  }
}
