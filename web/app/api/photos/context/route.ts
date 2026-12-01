/** GET /api/photos/context?jobId= — the job's address and its equipment, for tagging photos in the app. */

import { queryPg } from "@/lib/db"
import { requireAppUser } from "@/lib/auth"
import { handleRouteError, HttpError } from "@/lib/errors"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    const jobId = new URL(req.url).searchParams.get("jobId")
    if (!jobId || !/^[0-9a-f-]{36}$/i.test(jobId)) throw new HttpError(400, "jobId is required.")
    const loc = await queryPg<{ location_id: string; address: string; customer_id: string }>(
      `SELECT l.location_id, l.address, l.customer_id FROM jobs j JOIN service_locations l ON l.location_id = j.location_id
        WHERE j.job_id = $1 AND j.tenant_id = $2`, [jobId, user.tenantId])
    if (!loc[0]) throw new HttpError(404, "Job not found.")
    const equipment = await queryPg(
      `SELECT equipment_id, equipment_type, manufacturer, model, serial_number FROM equipment
        WHERE location_id = $1 AND tenant_id = $2 AND is_active ORDER BY equipment_type, manufacturer`,
      [loc[0].location_id, user.tenantId])
    return Response.json({ locationId: loc[0].location_id, customerId: loc[0].customer_id, address: loc[0].address, equipment })
  } catch (e) {
    return handleRouteError(e, "GET /api/photos/context", "Failed to load photo context")
  }
}
