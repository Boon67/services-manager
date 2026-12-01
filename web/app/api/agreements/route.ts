import { queryPg, withTransaction } from "@/lib/db"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    const { searchParams } = new URL(req.url)
    const customerId = searchParams.get("customerId")
    const status = searchParams.get("status")

    const filters: string[] = ["sa.tenant_id = $1"]
    const params: unknown[] = [user.tenantId]
    if (customerId) { params.push(customerId); filters.push(`sa.customer_id = $${params.length}`) }
    if (status) { params.push(status); filters.push(`sa.status = $${params.length}`) }

    const rows = await queryPg(
      `SELECT sa.agreement_id, sa.agreement_number, sa.status, sa.start_date, sa.end_date,
              sa.auto_renew, sa.created_at,
              c.name AS customer_name, c.customer_id,
              t.name AS tier_name, t.tier_id, t.visits_per_year, t.discount_pct, t.annual_price,
              t.includes_diagnostic, t.includes_no_overtime, t.priority_scheduling,
              nv.scheduled_month AS next_visit_month, nv.visit_type AS next_visit_type
       FROM service_agreements sa
       JOIN customers c ON c.customer_id = sa.customer_id
       JOIN agreement_tiers t ON t.tier_id = sa.tier_id
       LEFT JOIN LATERAL (
         SELECT scheduled_month, visit_type FROM agreement_visits
         WHERE agreement_id = sa.agreement_id AND status = 'UPCOMING'
         ORDER BY scheduled_month LIMIT 1
       ) nv ON true
       WHERE ${filters.join(" AND ")}
       ORDER BY sa.status = 'ACTIVE' DESC, sa.end_date DESC`,
      params,
    )
    return Response.json(rows)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    console.error("GET /api/agreements error:", e)
    return Response.json({ error: e instanceof Error ? e.message : "Failed to load agreements" }, { status: 500 })
  }
}

/** Generate visit records for an agreement's term. */
function generateVisits(
  startDate: string,
  endDate: string,
  visitsPerYear: number,
): { scheduledMonth: string; visitType: string }[] {
  const visits: { scheduledMonth: string; visitType: string }[] = []
  const start = new Date(startDate + "T00:00:00Z")
  const end = new Date(endDate + "T00:00:00Z")
  const startYear = start.getUTCFullYear()
  const endYear = end.getUTCFullYear()
  for (let y = startYear; y <= endYear; y++) {
    if (visitsPerYear >= 2) {
      visits.push({ scheduledMonth: `${y}-04-01`, visitType: "SPRING_AC" })
      visits.push({ scheduledMonth: `${y}-10-01`, visitType: "FALL_HEAT" })
    } else {
      visits.push({ scheduledMonth: `${y}-09-01`, visitType: "ANNUAL" })
    }
  }
  return visits.filter((v) => {
    const d = new Date(v.scheduledMonth + "T00:00:00Z")
    return d >= start && d <= end
  })
}

export async function POST(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const body = (await req.json()) as {
      customerId?: string
      tierId?: string
      startDate?: string
      termMonths?: number
    }
    if (!body.customerId || !body.tierId || !body.startDate) {
      return Response.json({ error: "customerId, tierId, and startDate are required" }, { status: 400 })
    }
    const termMonths = body.termMonths ?? 12
    const start = new Date(body.startDate + "T00:00:00Z")
    const end = new Date(start)
    end.setUTCMonth(end.getUTCMonth() + termMonths)
    const endDate = end.toISOString().slice(0, 10)

    const result = await withTransaction(async (query) => {
      // Verify customer and tier belong to this tenant
      const custRows = await query("SELECT customer_id FROM customers WHERE customer_id = $1 AND tenant_id = $2", [body.customerId, user.tenantId])
      if (!custRows[0]) return { error: "Customer not found", status: 404 }
      const tierRows = await query<{ visits_per_year: number }>("SELECT visits_per_year FROM agreement_tiers WHERE tier_id = $1 AND tenant_id = $2 AND is_active", [body.tierId, user.tenantId])
      if (!tierRows[0]) return { error: "Tier not found", status: 404 }

      // Check for overlapping active agreement
      const overlap = await query(
        `SELECT agreement_id FROM service_agreements
         WHERE customer_id = $1 AND tenant_id = $2 AND status = 'ACTIVE'
           AND daterange(start_date, end_date, '[]') && daterange($3::date, $4::date, '[]')`,
        [body.customerId, user.tenantId, body.startDate, endDate],
      )
      if (overlap[0]) return { error: "This customer already has an active agreement covering this period", status: 409 }

      // Generate agreement number
      const numRows = await query<{ max_suffix: number | null }>(
        `SELECT MAX(substring(agreement_number FROM 'MA-(\\d+)')::int) AS max_suffix
         FROM service_agreements WHERE tenant_id = $1`,
        [user.tenantId],
      )
      const nextNum = (numRows[0]?.max_suffix ?? 0) + 1
      const agreementNumber = `MA-${String(nextNum).padStart(4, "0")}`

      const agRows = await query<{ agreement_id: string }>(
        `INSERT INTO service_agreements (tenant_id, customer_id, tier_id, agreement_number, status, start_date, end_date, created_by)
         VALUES ($1, $2, $3, $4, 'ACTIVE', $5, $6, $7) RETURNING agreement_id`,
        [user.tenantId, body.customerId, body.tierId, agreementNumber, body.startDate, endDate, user.userId],
      )
      const agreementId = agRows[0].agreement_id

      // Generate visits
      const visits = generateVisits(body.startDate!, endDate, tierRows[0].visits_per_year)
      const now = new Date()
      for (const v of visits) {
        const status = new Date(v.scheduledMonth + "T00:00:00Z") < now ? "COMPLETED" : "UPCOMING"
        await query(
          `INSERT INTO agreement_visits (tenant_id, agreement_id, scheduled_month, visit_type, status)
           VALUES ($1, $2, $3, $4, $5)`,
          [user.tenantId, agreementId, v.scheduledMonth, v.visitType, status],
        )
      }

      return { agreementId, agreementNumber, visitsGenerated: visits.length }
    })

    if ("error" in result) return Response.json({ error: result.error }, { status: result.status })
    return Response.json(result, { status: 201 })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    console.error("POST /api/agreements error:", e)
    return Response.json({ error: e instanceof Error ? e.message : "Failed to create agreement" }, { status: 500 })
  }
}
