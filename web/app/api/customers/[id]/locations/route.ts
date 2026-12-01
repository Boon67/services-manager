/** POST /api/customers/:id/locations — { address, accessNotes?, hazardNotes? } — add a service location. */

import { queryPg } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { str } from "@/lib/validate"

export const dynamic = "force-dynamic"

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["DISPATCHER", "OFFICE_MANAGER", "OWNER"])
    const { id } = await params
    const b = await req.json().catch(() => ({}))
    const address = str(b.address, "Address", { required: true, max: 300 })
    const rows = await queryPg<{ location_id: string }>(
      `INSERT INTO service_locations (tenant_id, customer_id, address, access_notes, hazard_notes)
       SELECT $1, customer_id, $3, $4, $5 FROM customers WHERE customer_id = $2 AND tenant_id = $1
       RETURNING location_id`,
      [user.tenantId, id, address, str(b.accessNotes, "Access notes", { max: 500 }), str(b.hazardNotes, "Hazard notes", { max: 500 })],
    )
    if (!rows[0]) return Response.json({ error: "Customer not found" }, { status: 404 })
    await logAudit(user, { action: "customer.add_location", entityType: "customer", entityId: id, details: { address } })
    return Response.json(rows[0], { status: 201 })
  } catch (e) {
    return handleRouteError(e, "POST /api/customers/[id]/locations", "Failed to add location")
  }
}
