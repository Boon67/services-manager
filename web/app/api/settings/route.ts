/**
 * Company settings.
 *   GET   /api/settings — the company profile (any signed-in user; used for branding and tax display)
 *   PATCH /api/settings — owner only; partial update of the fields below
 */

import { queryPg } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { parseCompanyInput, publicCompany } from "@/lib/company-input"
import { logAudit } from "@/lib/audit"
import { COMPANY_COLUMNS, getCompany, invalidateCompany, rowToCompany, type Company } from "@/lib/tenant"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    await requireAppUser({ allowPasswordChangePending: true })
    const company = await getCompany()
    if (!company) return Response.json({ error: "Setup has not been completed." }, { status: 404 })
    return Response.json(publicCompany(company))
  } catch (e) {
    return handleRouteError(e, "GET /api/settings", "Failed to load settings")
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const body = await request.json().catch(() => ({}))
    const sets = parseCompanyInput(body, false)
    if (!sets.length) return Response.json({ error: "Nothing to update." }, { status: 400 })

    const before = await getCompany()
    const assignments = sets.map(([col], i) => `${col} = $${i + 2}`).join(", ")
    const rows = await queryPg(
      `UPDATE tenants SET ${assignments}, updated_at = now() WHERE tenant_id = $1 AND is_primary RETURNING ${COMPANY_COLUMNS}`,
      [user.tenantId, ...sets.map(([, v]) => v)],
    )
    if (!rows[0]) return Response.json({ error: "Company not found." }, { status: 404 })
    invalidateCompany()
    const after = rowToCompany(rows[0])

    const changed: Record<string, { from: unknown; to: unknown }> = {}
    for (const k of Object.keys(after) as (keyof Company)[]) {
      if (before && before[k] !== after[k]) changed[k] = { from: before[k], to: after[k] }
    }
    await logAudit(user, { action: "settings.update", entityType: "company", entityId: user.tenantId, details: changed })
    return Response.json(publicCompany(after))
  } catch (e) {
    return handleRouteError(e, "PATCH /api/settings", "Failed to save settings")
  }
}
