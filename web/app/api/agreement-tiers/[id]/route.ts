/**
 * PATCH /api/agreement-tiers/:id — office manager / owner.
 * Changes apply to agreements sold from now on; set isActive=false to retire a tier
 * (existing agreements on it keep running).
 */

import { queryPg } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { str, num, bool, assignments } from "@/lib/validate"

export const dynamic = "force-dynamic"

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const { id } = await params
    const b = await req.json().catch(() => ({}))
    const u = (v: unknown, f: () => unknown) => (v === undefined ? undefined : f())
    const set = assignments([
      ["name", u(b.name, () => str(b.name, "Name", { required: true, max: 60 }))],
      ["visits_per_year", u(b.visitsPerYear, () => num(b.visitsPerYear, "Visits per year", { required: true, min: 0, max: 12, int: true }))],
      ["discount_pct", u(b.discountPct, () => num(b.discountPct, "Parts discount %", { required: true, min: 0, max: 100 }))],
      ["annual_price", u(b.annualPrice, () => num(b.annualPrice, "Annual price", { required: true, min: 0, max: 100_000 }))],
      ["includes_diagnostic", u(b.includesDiagnostic, () => bool(b.includesDiagnostic))],
      ["includes_no_overtime", u(b.includesNoOvertime, () => bool(b.includesNoOvertime))],
      ["priority_scheduling", u(b.prioritySchedule, () => bool(b.prioritySchedule))],
      ["display_order", u(b.displayOrder, () => num(b.displayOrder, "Display order", { required: true, min: 0, max: 100, int: true }))],
      ["is_active", u(b.isActive, () => bool(b.isActive))],
    ], 3)
    if (!set.values.length) return Response.json({ error: "Nothing to update." }, { status: 400 })
    const rows = await queryPg(
      `UPDATE agreement_tiers SET ${set.sql} WHERE tier_id = $1 AND tenant_id = $2 RETURNING tier_id`,
      [id, user.tenantId, ...set.values],
    )
    if (!rows[0]) return Response.json({ error: "Tier not found" }, { status: 404 })
    await logAudit(user, { action: "tier.update", entityType: "agreement_tier", entityId: id, details: b })
    return Response.json({ ok: true })
  } catch (e) {
    return handleRouteError(e, "PATCH /api/agreement-tiers/[id]", "Failed to update tier")
  }
}
