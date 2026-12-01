/**
 * GET   /api/jobs  — list jobs for the caller's tenant, joined with customer,
 *                    location, and (if scheduled) the latest active
 *                    appointment/technician.
 * POST  /api/jobs  — two actions, chosen by body shape:
 *                    - { action: "create", customerId, jobType, ... } creates an
 *                      UNSCHEDULED job (the "customer calls in" intake action).
 *                    - { jobId, technicianId, startTime, endTime } schedules or
 *                      reschedules a job onto a technician. Relies on the
 *                      database's GIST exclusion constraint to reject overlapping
 *                      double-bookings — surfaced as a clean 409, not a 500.
 * PATCH /api/jobs  — advance a job's status through the allowed state machine.
 */

import { queryPg, withTransaction, setActor } from "@/lib/db"
import { logAudit } from "@/lib/audit"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"
import { getTaxRate } from "@/lib/tenant"
import { autoDraftIfReady } from "@/lib/invoice-build"

export const dynamic = "force-dynamic"

const PRIORITIES = ["EMERGENCY", "URGENT", "STANDARD", "FLEXIBLE"]

export async function GET() {
  try {
    const user = await requireAppUser()
    // LATERAL picks one appointment per job (the newest non-cancelled one), so a
    // rescheduled job doesn't appear twice on the board.
    const rows = await queryPg(
      `SELECT
         j.job_id, j.job_type, j.description, j.priority, j.status,
         c.name AS customer_name, c.primary_phone,
         sl.address,
         a.appointment_id, a.time_range, a.status AS appointment_status,
         t.technician_id, tu.full_name AS technician_name,
         -- Latest time the job entered each status (for "En route since 8:52").
         (SELECT json_agg(json_build_object('status', h.new_status, 'at', h.at) ORDER BY h.at)
            FROM (SELECT new_status, max(changed_at) AS at FROM job_status_history
                  WHERE job_id = j.job_id GROUP BY new_status) h) AS status_history
       FROM jobs j
       JOIN customers c ON c.customer_id = j.customer_id
       JOIN service_locations sl ON sl.location_id = j.location_id
       LEFT JOIN LATERAL (
         SELECT appointment_id, time_range, status, technician_id
         FROM appointments
         WHERE job_id = j.job_id AND tenant_id = j.tenant_id AND status <> 'CANCELLED'
         ORDER BY created_at DESC
         LIMIT 1
       ) a ON true
       LEFT JOIN technicians t ON t.technician_id = a.technician_id
       LEFT JOIN users tu ON tu.user_id = t.user_id
       WHERE j.tenant_id = $1
       ORDER BY j.created_at DESC`,
      [user.tenantId],
    )
    return Response.json(rows)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "GET /api/jobs", "Failed to load jobs")
  }
}

async function createJob(
  user: Awaited<ReturnType<typeof requireAppUser>>,
  body: { customerId?: string; locationId?: string; jobType?: string; description?: string; priority?: string },
) {
  const { customerId, jobType, description } = body
  const priority = body.priority ?? "STANDARD"
  if (!customerId || !jobType?.trim()) {
    return Response.json({ error: "customerId and jobType are required" }, { status: 400 })
  }
  if (!PRIORITIES.includes(priority)) {
    return Response.json({ error: "Invalid priority" }, { status: 400 })
  }

  // Default to the customer's first service location when none is chosen. The
  // location must belong to the same customer and tenant.
  const locationRows = await queryPg<{ location_id: string }>(
    `SELECT location_id FROM service_locations
     WHERE customer_id = $1 AND tenant_id = $2 ${body.locationId ? "AND location_id = $3" : ""}
     ORDER BY location_id LIMIT 1`,
    body.locationId ? [customerId, user.tenantId, body.locationId] : [customerId, user.tenantId],
  )
  const locationId = locationRows[0]?.location_id
  if (!locationId) {
    return Response.json({ error: "Customer or service location not found for this tenant" }, { status: 404 })
  }

  const rows = await withTransaction(async (query) => {
    await setActor(query, user.userId)
    return query<{ job_id: string }>(
      `INSERT INTO jobs (tenant_id, customer_id, location_id, job_type, description, priority, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'UNSCHEDULED')
       RETURNING job_id`,
      [user.tenantId, customerId, locationId, jobType.trim(), description?.trim() || null, priority],
    )
  })
  return Response.json({ jobId: rows[0]?.job_id }, { status: 201 })
}

export async function POST(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["DISPATCHER", "OFFICE_MANAGER", "OWNER"])

    const body = await req.json()
    if (body?.action === "create") {
      return await createJob(user, body)
    }

    const { jobId, technicianId, startTime, endTime } = body as {
      jobId: string
      technicianId: string
      startTime: string
      endTime: string
    }
    if (!jobId || !technicianId || !startTime || !endTime) {
      return Response.json({ error: "jobId, technicianId, startTime, and endTime are required" }, { status: 400 })
    }
    const start = new Date(startTime)
    const end = new Date(endTime)
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      return Response.json({ error: "endTime must be a valid time after startTime" }, { status: 400 })
    }

    const result = await withTransaction(async (query) => {
      await setActor(query, user.userId)
      const jobRows = await query<{ status: string }>(
        "SELECT status FROM jobs WHERE job_id = $1 AND tenant_id = $2 FOR UPDATE",
        [jobId, user.tenantId],
      )
      const job = jobRows[0]
      if (!job) return { error: "Job not found for this tenant", status: 404 } as const
      if (job.status !== "UNSCHEDULED" && job.status !== "SCHEDULED") {
        return { error: `A ${job.status.toLowerCase()} job cannot be (re)scheduled.`, status: 409 } as const
      }

      const techRows = await query<{ technician_id: string }>(
        "SELECT technician_id FROM technicians WHERE technician_id = $1 AND tenant_id = $2 AND is_active",
        [technicianId, user.tenantId],
      )
      if (!techRows[0]) return { error: "Technician not found for this tenant", status: 404 } as const

      // Rescheduling: cancel the previous active appointment first. The
      // exclusion constraint ignores CANCELLED rows, so the old slot is freed.
      await query(
        `UPDATE appointments SET status = 'CANCELLED'
         WHERE job_id = $1 AND tenant_id = $2 AND status = 'SCHEDULED'`,
        [jobId, user.tenantId],
      )

      const appointment = await query<{ appointment_id: string }>(
        `INSERT INTO appointments (tenant_id, job_id, technician_id, time_range, status)
         VALUES ($1, $2, $3, tstzrange($4, $5), 'SCHEDULED')
         RETURNING appointment_id`,
        [user.tenantId, jobId, technicianId, start.toISOString(), end.toISOString()],
      )
      await query(`UPDATE jobs SET status = 'SCHEDULED', updated_at = now() WHERE job_id = $1 AND tenant_id = $2`, [
        jobId,
        user.tenantId,
      ])
      await logAudit(user, { action: "job.schedule", entityType: "job", entityId: jobId, details: { technicianId, appointmentId: appointment[0]?.appointment_id } }, query)
      return { appointmentId: appointment[0]?.appointment_id } as const
    })

    if ("error" in result) {
      return Response.json({ error: result.error }, { status: result.status })
    }
    return Response.json(result)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    // The exclusion constraint raises a Postgres error with code 23P01 on overlap.
    const pgError = e as { code?: string }
    if (pgError?.code === "23P01") {
      return Response.json(
        { error: "That technician already has an appointment overlapping this time slot." },
        { status: 409 },
      )
    }
    return handleRouteError(e, "POST /api/jobs", "Failed to schedule job")
  }
}

/**
 * Allowed status transitions for PATCH. INVOICED is set only by POST
 * /api/invoices, never directly. EN_ROUTE -> SCHEDULED lets a technician undo
 * an accidental "on my way" tap.
 */
const TRANSITIONS: Record<string, string[]> = {
  UNSCHEDULED: ["CANCELLED"],
  SCHEDULED: ["EN_ROUTE", "CANCELLED"],
  EN_ROUTE: ["IN_PROGRESS", "SCHEDULED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
  INVOICED: [],
}

/** Cancelling is an office decision, not a technician one. */
const OFFICE_ONLY_TARGETS = ["CANCELLED"]

/**
 * PATCH /api/jobs — update a job's status. Used by the mobile day-planner for
 * technician-driven transitions (SCHEDULED -> EN_ROUTE -> IN_PROGRESS -> COMPLETED)
 * and by the office for cancellations.
 */
export async function PATCH(req: Request) {
  try {
    const user = await requireAppUser()
    const body = await req.json()
    const { jobId, status } = body as { jobId: string; status: string }
    if (!jobId || !status || !(status in TRANSITIONS)) {
      return Response.json({ error: "jobId and a valid status are required" }, { status: 400 })
    }
    if (OFFICE_ONLY_TARGETS.includes(status)) {
      assertRole(user, ["DISPATCHER", "OFFICE_MANAGER", "OWNER"])
    }

    const taxRate = await getTaxRate()
    const result = await withTransaction(async (query) => {
      await setActor(query, user.userId)
      const rows = await query<{ status: string }>(
        "SELECT status FROM jobs WHERE job_id = $1 AND tenant_id = $2 FOR UPDATE",
        [jobId, user.tenantId],
      )
      const current = rows[0]?.status
      if (!current) return { error: "Job not found for this tenant", status: 404 } as const
      if (!TRANSITIONS[current].includes(status)) {
        return { error: `Cannot move a job from ${current} to ${status}.`, status: 409 } as const
      }
      await query(`UPDATE jobs SET status = $1, updated_at = now() WHERE job_id = $2 AND tenant_id = $3`, [
        status,
        jobId,
        user.tenantId,
      ])
      await logAudit(user, { action: "job.status", entityType: "job", entityId: jobId, details: { from: current, to: status } }, query)
      // Keep the appointment's own status in step with the job.
      const appointmentStatus: Record<string, string> = {
        EN_ROUTE: "EN_ROUTE",
        IN_PROGRESS: "ON_SITE",
        COMPLETED: "COMPLETED",
        CANCELLED: "CANCELLED",
        SCHEDULED: "SCHEDULED",
      }
      if (appointmentStatus[status]) {
        await query(
          `UPDATE appointments SET status = $1
           WHERE job_id = $2 AND tenant_id = $3 AND status NOT IN ('CANCELLED', 'COMPLETED')`,
          [appointmentStatus[status], jobId, user.tenantId],
        )
      }
      // A completed job whose work order the customer already signed becomes
      // a draft invoice right away, waiting in the office's "Ready to send" queue.
      const draft = status === "COMPLETED" ? await autoDraftIfReady(query, user, jobId, taxRate) : null
      return { ok: true, draftInvoice: draft ? { invoiceId: draft.invoiceId, invoiceNumber: draft.invoiceNumber } : null } as const
    })

    if ("error" in result) {
      return Response.json({ error: result.error }, { status: result.status })
    }
    return Response.json(result)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "PATCH /api/jobs", "Failed to update job status")
  }
}
