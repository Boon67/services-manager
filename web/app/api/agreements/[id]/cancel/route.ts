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
      const agRows = await query<{ status: string }>(
        "SELECT status FROM service_agreements WHERE agreement_id = $1 AND tenant_id = $2 FOR UPDATE",
        [agreementId, user.tenantId],
      )
      if (!agRows[0]) return { error: "Agreement not found", status: 404 }
      if (agRows[0].status === "CANCELLED") return { error: "Agreement is already cancelled", status: 409 }

      await query(
        "UPDATE service_agreements SET status = 'CANCELLED', auto_renew = false, updated_at = now() WHERE agreement_id = $1",
        [agreementId],
      )
      // Void future unscheduled visits
      const voided = await query(
        `UPDATE agreement_visits SET status = 'SKIPPED'
         WHERE agreement_id = $1 AND status = 'UPCOMING' RETURNING visit_id`,
        [agreementId],
      )
      return { cancelled: true, visitsSkipped: voided.length }
    })

    if ("error" in result) return Response.json({ error: result.error }, { status: result.status })
    return Response.json(result)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "/api/agreements/[id]/cancel", "Failed to cancel agreement")
  }
}
