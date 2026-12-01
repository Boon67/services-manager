/**
 * Maintenance agreement tiers (e.g. Gold / Silver / Bronze).
 *   GET  /api/agreement-tiers         — active tiers (everyone)
 *   GET  /api/agreement-tiers?all=1   — include retired tiers (office manager / owner)
 *   POST /api/agreement-tiers         — create (office manager / owner)
 */

import { queryPg } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { str, num, bool } from "@/lib/validate"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    const all = new URL(req.url).searchParams.get("all") === "1"
    if (all) assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const rows = await queryPg(
      `SELECT tier_id, name, visits_per_year, discount_pct, annual_price,
              includes_diagnostic, includes_no_overtime, priority_scheduling, display_order, is_active
       FROM agreement_tiers WHERE tenant_id = $1 AND ($2 OR is_active) ORDER BY is_active DESC, display_order, name`,
      [user.tenantId, all],
    )
    return Response.json(rows)
  } catch (e) {
    return handleRouteError(e, "GET /api/agreement-tiers", "Failed to load tiers")
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const b = await req.json().catch(() => ({}))
    const name = str(b.name, "Name", { required: true, max: 60 })
    const visits = num(b.visitsPerYear, "Visits per year", { required: true, min: 0, max: 12, int: true })
    const discount = num(b.discountPct, "Parts discount %", { min: 0, max: 100 }) ?? 0
    const price = num(b.annualPrice, "Annual price", { required: true, min: 0, max: 100_000 })
    const order = num(b.displayOrder, "Display order", { min: 0, max: 100, int: true }) ?? 0
    const rows = await queryPg<{ tier_id: string }>(
      `INSERT INTO agreement_tiers (tenant_id, name, visits_per_year, discount_pct, annual_price,
              includes_diagnostic, includes_no_overtime, priority_scheduling, display_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING tier_id`,
      [user.tenantId, name, visits, discount, price, bool(b.includesDiagnostic) ?? false,
        bool(b.includesNoOvertime) ?? false, bool(b.prioritySchedule) ?? true, order],
    )
    await logAudit(user, { action: "tier.create", entityType: "agreement_tier", entityId: rows[0].tier_id, details: { name, price, visits, discount } })
    return Response.json(rows[0], { status: 201 })
  } catch (e) {
    return handleRouteError(e, "POST /api/agreement-tiers", "Failed to create tier")
  }
}
