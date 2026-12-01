/** GET /api/technicians — list active technicians for the caller's tenant, for the assign-job UI. */

import { queryPg } from "@/lib/db"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, authErrorResponse } from "@/lib/auth"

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
    const authRes = authErrorResponse(e)
    if (authRes) return authRes
    return handleRouteError(e, "GET /api/technicians", "Failed to load technicians")
  }
}
