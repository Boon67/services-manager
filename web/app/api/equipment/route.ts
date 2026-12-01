import { queryPg } from "@/lib/db"
import { requireAppUser, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    const { searchParams } = new URL(req.url)
    const customerId = searchParams.get("customerId")
    const locationId = searchParams.get("locationId")

    const filters: string[] = ["e.tenant_id = $1"]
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
    console.error("GET /api/equipment error:", e)
    return Response.json({ error: e instanceof Error ? e.message : "Failed to load equipment" }, { status: 500 })
  }
}
