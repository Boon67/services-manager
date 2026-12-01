/** DELETE /api/users/:id/sessions — owner only. Sign a user out on every device. */

import { queryPg } from "@/lib/db"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"
import { logAudit } from "@/lib/audit"

export const dynamic = "force-dynamic"

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const { id } = await params
    const rows = await queryPg(
      `DELETE FROM sessions s USING users u
        WHERE s.user_id = u.user_id AND u.user_id = $1 AND u.tenant_id = $2
       RETURNING s.session_id`,
      [id, user.tenantId],
    )
    await logAudit(user, { action: "user.signout_all", entityType: "user", entityId: id, details: { revoked: rows.length } })
    return Response.json({ ok: true, revoked: rows.length })
  } catch (e) {
    const authRes = authErrorResponse(e)
    if (authRes) return authRes
    console.error("DELETE /api/users/[id]/sessions error:", e)
    return Response.json({ error: "Failed to sign user out" }, { status: 500 })
  }
}
