/**
 * GET  /api/customers — list customers for the caller's tenant with their primary
 *                       service location and a count of past jobs, for the CRM screen.
 * POST /api/customers — create a customer and their first service location in one
 *                       transaction (the "new caller" intake action).
 */

import { queryPg, withTransaction } from "@/lib/db"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const user = await requireAppUser()
    // LATERAL takes one location per customer so multi-location customers
    // aren't listed twice.
    const rows = await queryPg(
      `SELECT
         c.customer_id, c.name, c.customer_type, c.primary_phone, c.email,
         sl.location_id, sl.address, sl.access_notes, sl.hazard_notes,
         (SELECT count(*) FROM jobs j WHERE j.customer_id = c.customer_id AND j.tenant_id = c.tenant_id) AS job_count
       FROM customers c
       LEFT JOIN LATERAL (
         SELECT location_id, address, access_notes, hazard_notes
         FROM service_locations
         WHERE customer_id = c.customer_id AND tenant_id = c.tenant_id
         ORDER BY location_id
         LIMIT 1
       ) sl ON true
       WHERE c.tenant_id = $1
       ORDER BY c.name`,
      [user.tenantId],
    )
    return Response.json(rows)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    console.error("GET /api/customers error:", e)
    return Response.json({ error: e instanceof Error ? e.message : "Failed to load customers" }, { status: 500 })
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["DISPATCHER", "OFFICE_MANAGER", "OWNER"])
    const body = (await req.json()) as {
      name?: string
      customerType?: string
      primaryPhone?: string
      email?: string
      address?: string
      accessNotes?: string
      hazardNotes?: string
    }

    const name = body.name?.trim()
    const address = body.address?.trim()
    const customerType = body.customerType ?? "RESIDENTIAL"
    if (!name || !address) {
      return Response.json({ error: "name and address are required" }, { status: 400 })
    }
    if (customerType !== "RESIDENTIAL" && customerType !== "COMMERCIAL") {
      return Response.json({ error: "customerType must be RESIDENTIAL or COMMERCIAL" }, { status: 400 })
    }
    const email = body.email?.trim() || null
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json({ error: "email is not valid" }, { status: 400 })
    }

    const created = await withTransaction(async (query) => {
      const customerRows = await query<{ customer_id: string }>(
        `INSERT INTO customers (tenant_id, name, customer_type, primary_phone, email)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING customer_id`,
        [user.tenantId, name, customerType, body.primaryPhone?.trim() || null, email],
      )
      const customerId = customerRows[0].customer_id
      const locationRows = await query<{ location_id: string }>(
        `INSERT INTO service_locations (tenant_id, customer_id, address, access_notes, hazard_notes)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING location_id`,
        [user.tenantId, customerId, address, body.accessNotes?.trim() || null, body.hazardNotes?.trim() || null],
      )
      return { customerId, locationId: locationRows[0].location_id }
    })

    return Response.json(created, { status: 201 })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    console.error("POST /api/customers error:", e)
    return Response.json({ error: e instanceof Error ? e.message : "Failed to create customer" }, { status: 500 })
  }
}
