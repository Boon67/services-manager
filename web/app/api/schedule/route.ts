/**
 * GET /api/schedule?from=YYYY-MM-DD&to=YYYY-MM-DD[&technicianId=...]
 *
 * Returns everything the calendar view needs in one round trip:
 *   - appointments: scheduled/active appointments with job + customer + equipment info
 *   - unassigned: UNSCHEDULED jobs waiting for dispatch
 *   - agreementVisits: agreement visits due in the range that haven't been scheduled yet
 *   - technicians: all active technicians with their skills
 */

import { queryPg } from "@/lib/db"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    const { searchParams } = new URL(req.url)
    const from = searchParams.get("from")
    const to = searchParams.get("to")
    const technicianId = searchParams.get("technicianId")

    if (!from || !to) {
      return Response.json({ error: "from and to date params are required (YYYY-MM-DD)" }, { status: 400 })
    }

    const techFilter = technicianId ? "AND a.technician_id = $4" : ""
    const techParams = technicianId ? [user.tenantId, from, to, technicianId] : [user.tenantId, from, to]

    // 1. Appointments in the range
    const appointments = await queryPg(
      `SELECT
         a.appointment_id, a.job_id, a.technician_id, a.time_range, a.status AS appointment_status,
         lower(a.time_range) AS start_time, upper(a.time_range) AS end_time,
         j.job_type, j.description, j.priority, j.status AS job_status, j.equipment_id,
         c.name AS customer_name, c.customer_id, c.primary_phone, c.email AS customer_email,
         sl.address, sl.access_notes, sl.hazard_notes,
         tu.full_name AS technician_name,
         e.equipment_type, e.manufacturer AS equipment_manufacturer, e.model AS equipment_model,
         (SELECT json_agg(json_build_object('status', h.new_status, 'at', h.at) ORDER BY h.at)
            FROM (SELECT new_status, max(changed_at) AS at FROM job_status_history
                  WHERE job_id = j.job_id GROUP BY new_status) h) AS status_history
       FROM appointments a
       JOIN jobs j ON j.job_id = a.job_id
       JOIN customers c ON c.customer_id = j.customer_id
       JOIN service_locations sl ON sl.location_id = j.location_id
       JOIN technicians t ON t.technician_id = a.technician_id
       JOIN users tu ON tu.user_id = t.user_id
       LEFT JOIN equipment e ON e.equipment_id = j.equipment_id
       WHERE a.tenant_id = $1
         AND a.status <> 'CANCELLED'
         -- "to" is inclusive: run through the end of that day (midnight after it).
         AND a.time_range && tstzrange($2::date::timestamptz, ($3::date + 1)::timestamptz)
         ${techFilter}
       ORDER BY lower(a.time_range)`,
      techParams,
    )

    // 2. Unassigned jobs
    const unassigned = await queryPg(
      `SELECT j.job_id, j.job_type, j.priority, j.status, j.description, j.created_at,
              c.name AS customer_name, sl.address,
              sa.agreement_id IS NOT NULL AS has_agreement,
              CASE WHEN sa.agreement_id IS NOT NULL THEN at.name ELSE NULL END AS tier_name
       FROM jobs j
       JOIN customers c ON c.customer_id = j.customer_id
       JOIN service_locations sl ON sl.location_id = j.location_id
       LEFT JOIN service_agreements sa ON sa.customer_id = j.customer_id AND sa.tenant_id = j.tenant_id AND sa.status = 'ACTIVE'
       LEFT JOIN agreement_tiers at ON at.tier_id = sa.tier_id
       WHERE j.tenant_id = $1 AND j.status = 'UNSCHEDULED'
       ORDER BY
         CASE j.priority WHEN 'EMERGENCY' THEN 0 WHEN 'URGENT' THEN 1 WHEN 'STANDARD' THEN 2 ELSE 3 END,
         j.created_at`,
      [user.tenantId],
    )

    // 3. Agreement visits due in the range that are still UPCOMING
    const agreementVisits = await queryPg(
      `SELECT av.visit_id, av.agreement_id, av.scheduled_month, av.visit_type, av.status,
              sa.agreement_number, c.name AS customer_name,
              at.name AS tier_name
       FROM agreement_visits av
       JOIN service_agreements sa ON sa.agreement_id = av.agreement_id
       JOIN customers c ON c.customer_id = sa.customer_id
       JOIN agreement_tiers at ON at.tier_id = sa.tier_id
       WHERE av.tenant_id = $1
         AND av.status = 'UPCOMING'
         AND av.scheduled_month >= $2::date AND av.scheduled_month <= $3::date
       ORDER BY av.scheduled_month`,
      [user.tenantId, from, to],
    )

    // 4. Technicians
    const technicians = await queryPg(
      `SELECT t.technician_id, u.full_name, t.skills
       FROM technicians t
       JOIN users u ON u.user_id = t.user_id
       WHERE t.tenant_id = $1 AND t.is_active
       ORDER BY u.full_name`,
      [user.tenantId],
    )

    return Response.json({ appointments, unassigned, agreementVisits, technicians })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "GET /api/schedule", "Failed to load schedule")
  }
}
