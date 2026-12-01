/** GET /api/technicians — list active technicians for the caller's tenant, for the assign-job UI. */

import { queryPg } from "@/lib/db"
import { requireAppUser } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const user = await requireAppUser()
    const rows = await queryPg(
      `SELECT t.technician_id, u.full_name, t.skills
       FROM technicians t
       JOIN users u ON u.user_id = t.user_id
       WHERE t.tenant_id = $1 AND t.is_active
       ORDER BY u.full_name`,
      [user.tenantId],
    )
    return Response.json(rows)
  } catch (e) {
    console.error("GET /api/technicians error:", e)
    return Response.json({ error: e instanceof Error ? e.message : "Failed to load technicians" }, { status: 500 })
  }
}
