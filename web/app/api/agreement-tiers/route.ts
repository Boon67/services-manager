import { queryPg } from "@/lib/db"
import { requireAppUser, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const user = await requireAppUser()
    const rows = await queryPg(
      `SELECT tier_id, name, visits_per_year, discount_pct, annual_price,
              includes_diagnostic, includes_no_overtime, priority_scheduling, display_order
       FROM agreement_tiers WHERE tenant_id = $1 AND is_active ORDER BY display_order`,
      [user.tenantId],
    )
    return Response.json(rows)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return Response.json({ error: e instanceof Error ? e.message : "Failed to load tiers" }, { status: 500 })
  }
}
