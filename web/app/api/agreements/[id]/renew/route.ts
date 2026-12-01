import { withTransaction } from "@/lib/db"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const { id: agreementId } = await params

    const result = await withTransaction(async (query) => {
      const agRows = await query<{ status: string; end_date: string; tier_id: string; tenant_id: string }>(
        "SELECT status, end_date, tier_id, tenant_id FROM service_agreements WHERE agreement_id = $1 AND tenant_id = $2 FOR UPDATE",
        [agreementId, user.tenantId],
      )
      const ag = agRows[0]
      if (!ag) return { error: "Agreement not found", status: 404 }
      if (ag.status !== "ACTIVE" && ag.status !== "PENDING_RENEWAL") {
        return { error: `Cannot renew a ${ag.status.toLowerCase()} agreement`, status: 409 }
      }

      const tierRows = await query<{ visits_per_year: number }>(
        "SELECT visits_per_year FROM agreement_tiers WHERE tier_id = $1", [ag.tier_id],
      )
      const visitsPerYear = tierRows[0]?.visits_per_year ?? 1

      // Extend by 1 year from current end date
      const oldEnd = new Date(ag.end_date + "T00:00:00Z")
      const newEnd = new Date(oldEnd)
      newEnd.setUTCFullYear(newEnd.getUTCFullYear() + 1)
      const newEndDate = newEnd.toISOString().slice(0, 10)

      await query(
        "UPDATE service_agreements SET end_date = $1, status = 'ACTIVE', updated_at = now() WHERE agreement_id = $2",
        [newEndDate, agreementId],
      )

      // Generate visits for the new year
      const visits: { month: string; type: string }[] = []
      const y = newEnd.getUTCFullYear()
      if (visitsPerYear >= 2) {
        // Spring/fall visits for the renewal year
        for (const ry of [oldEnd.getUTCFullYear(), y]) {
          visits.push({ month: `${ry}-04-01`, type: "SPRING_AC" })
          visits.push({ month: `${ry}-10-01`, type: "FALL_HEAT" })
        }
      } else {
        visits.push({ month: `${oldEnd.getUTCFullYear()}-09-01`, type: "ANNUAL" })
        visits.push({ month: `${y}-09-01`, type: "ANNUAL" })
      }
      // Only insert visits that don't already exist and are within the new period
      let added = 0
      for (const v of visits) {
        const vDate = new Date(v.month + "T00:00:00Z")
        if (vDate < oldEnd || vDate > newEnd) continue
        const exists = await query(
          "SELECT visit_id FROM agreement_visits WHERE agreement_id = $1 AND scheduled_month = $2",
          [agreementId, v.month],
        )
        if (!exists[0]) {
          await query(
            `INSERT INTO agreement_visits (tenant_id, agreement_id, scheduled_month, visit_type, status)
             VALUES ($1, $2, $3, $4, 'UPCOMING')`,
            [user.tenantId, agreementId, v.month, v.type],
          )
          added++
        }
      }

      return { renewed: true, newEndDate, visitsAdded: added }
    })

    if ("error" in result) return Response.json({ error: result.error }, { status: result.status })
    return Response.json(result)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "/api/agreements/[id]/renew", "Failed to renew agreement")
  }
}
