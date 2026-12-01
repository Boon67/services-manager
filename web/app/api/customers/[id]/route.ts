import { queryPg } from "@/lib/db"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"
import { logAudit } from "@/lib/audit"
import { str, oneOf, assignments } from "@/lib/validate"

export const dynamic = "force-dynamic"

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    const { id: customerId } = await params

    // 1. Customer info
    const customerRows = await queryPg(
      `SELECT c.customer_id, c.name, c.customer_type, c.primary_phone, c.email, c.created_at
       FROM customers c WHERE c.customer_id = $1 AND c.tenant_id = $2`,
      [customerId, user.tenantId],
    )
    if (!customerRows[0]) return Response.json({ error: "Customer not found" }, { status: 404 })

    // 2. Locations with equipment
    const locations = await queryPg(
      `SELECT l.location_id, l.address, l.access_notes, l.hazard_notes FROM service_locations l
       WHERE l.customer_id = $1 AND l.tenant_id = $2 ORDER BY l.location_id`,
      [customerId, user.tenantId],
    )
    const locIds = locations.map((l: Record<string, unknown>) => l.location_id)
    const equipment = locIds.length
      ? await queryPg(
          `SELECT e.*,
                  CASE WHEN e.warranty_expires >= CURRENT_DATE THEN true ELSE false END AS warranty_active
           FROM equipment e WHERE e.customer_id = $1 AND e.tenant_id = $2 AND e.is_active
           ORDER BY e.install_date DESC`,
          [customerId, user.tenantId],
        )
      : []
    const equipByLoc = new Map<string, unknown[]>()
    for (const e of equipment) {
      const lid = (e as Record<string, unknown>).location_id as string
      const list = equipByLoc.get(lid) ?? []
      list.push(e)
      equipByLoc.set(lid, list)
    }

    // 3. Agreements with upcoming visits
    const agreements = await queryPg(
      `SELECT sa.agreement_id, sa.agreement_number, sa.status, sa.start_date, sa.end_date,
              sa.auto_renew, t.name AS tier_name, t.discount_pct, t.annual_price,
              t.visits_per_year, t.includes_diagnostic, t.includes_no_overtime
       FROM service_agreements sa
       JOIN agreement_tiers t ON t.tier_id = sa.tier_id
       WHERE sa.customer_id = $1 AND sa.tenant_id = $2
       ORDER BY sa.status = 'ACTIVE' DESC, sa.start_date DESC`,
      [customerId, user.tenantId],
    )
    const agIds = agreements.map((a: Record<string, unknown>) => a.agreement_id)
    const visits = agIds.length
      ? await queryPg(
          `SELECT visit_id, agreement_id, scheduled_month, visit_type, status
           FROM agreement_visits WHERE agreement_id = ANY($1::uuid[]) AND tenant_id = $2
           ORDER BY scheduled_month`,
          [agIds, user.tenantId],
        )
      : []
    const visitsByAg = new Map<string, unknown[]>()
    for (const v of visits) {
      const aid = (v as Record<string, unknown>).agreement_id as string
      const list = visitsByAg.get(aid) ?? []
      list.push(v)
      visitsByAg.set(aid, list)
    }

    // 4. Recent jobs (last 20)
    const recentJobs = await queryPg(
      `SELECT j.job_id, j.job_type, j.status, j.priority, j.created_at, j.updated_at,
              j.equipment_id, e.equipment_type, e.manufacturer, e.model
       FROM jobs j
       LEFT JOIN equipment e ON e.equipment_id = j.equipment_id
       WHERE j.customer_id = $1 AND j.tenant_id = $2
       ORDER BY j.created_at DESC LIMIT 20`,
      [customerId, user.tenantId],
    )

    // 5. Invoice summary and lifetime value
    const finSummary = await queryPg<{
      total_invoiced: string; total_paid: string; total_outstanding: string; job_count: string
    }>(
      `SELECT
         COALESCE(SUM(i.total), 0) AS total_invoiced,
         COALESCE(SUM(COALESCE(p.paid, 0)), 0) AS total_paid,
         COALESCE(SUM(i.total - COALESCE(p.paid, 0)), 0) AS total_outstanding,
         (SELECT count(*) FROM jobs WHERE customer_id = $1 AND tenant_id = $2)::text AS job_count
       FROM invoices i
       LEFT JOIN (SELECT invoice_id, SUM(amount) AS paid FROM payments WHERE tenant_id = $2 AND voided_at IS NULL GROUP BY invoice_id) p
         ON p.invoice_id = i.invoice_id
       WHERE i.customer_id = $1 AND i.tenant_id = $2 AND i.status <> 'VOID'`,
      [customerId, user.tenantId],
    )

    return Response.json({
      customer: customerRows[0],
      locations: locations.map((l: Record<string, unknown>) => ({
        ...l,
        equipment: equipByLoc.get(l.location_id as string) ?? [],
      })),
      agreements: agreements.map((a: Record<string, unknown>) => ({
        ...a,
        visits: visitsByAg.get(a.agreement_id as string) ?? [],
      })),
      recentJobs,
      financials: {
        totalInvoiced: Number(finSummary[0]?.total_invoiced ?? 0),
        totalPaid: Number(finSummary[0]?.total_paid ?? 0),
        totalOutstanding: Number(finSummary[0]?.total_outstanding ?? 0),
        jobCount: Number(finSummary[0]?.job_count ?? 0),
      },
    })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "GET /api/customers/[id]", "Failed to load customer")
  }
}

/** PATCH /api/customers/:id — { name?, customerType?, primaryPhone?, email? } (dispatcher and up). */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["DISPATCHER", "OFFICE_MANAGER", "OWNER"])
    const { id } = await params
    const b = await req.json().catch(() => ({}))
    const set = assignments([
      ["name", b.name === undefined ? undefined : str(b.name, "Name", { required: true, max: 160 })],
      ["customer_type", b.customerType === undefined ? undefined : oneOf(b.customerType, "Type", ["RESIDENTIAL", "COMMERCIAL"] as const, { required: true })],
      ["primary_phone", b.primaryPhone === undefined ? undefined : str(b.primaryPhone, "Phone", { max: 40 })],
      ["email", b.email === undefined ? undefined : str(b.email, "Email", { max: 160 })],
    ], 3)
    if (!set.values.length) return Response.json({ error: "Nothing to update." }, { status: 400 })
    const rows = await queryPg(
      `UPDATE customers SET ${set.sql} WHERE customer_id = $1 AND tenant_id = $2 RETURNING customer_id`,
      [id, user.tenantId, ...set.values],
    )
    if (!rows[0]) return Response.json({ error: "Customer not found" }, { status: 404 })
    await logAudit(user, { action: "customer.update", entityType: "customer", entityId: id, details: b })
    return Response.json({ ok: true })
  } catch (e) {
    return handleRouteError(e, "PATCH /api/customers/[id]", "Failed to update customer")
  }
}
