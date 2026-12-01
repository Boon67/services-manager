/**
 * POST /api/users/:id/reset-password — owner only.
 * Body: { password? }. Without a password a temporary one is generated and
 * returned once. The user is signed out everywhere and must choose a new
 * password at next sign-in.
 */

import { queryPg } from "@/lib/db"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"
import { hashPassword, validatePassword, generateTempPassword } from "@/lib/password"
import { logAudit } from "@/lib/audit"

export const dynamic = "force-dynamic"

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const { id } = await params
    const body = await request.json().catch(() => ({}))

    const generated = !body.password
    const password: string = generated ? generateTempPassword() : body.password
    const invalid = validatePassword(password)
    if (invalid) return Response.json({ error: invalid }, { status: 400 })

    const rows = await queryPg(
      `UPDATE users SET password_hash = $3, must_change_password = true, password_changed_at = now()
        WHERE user_id = $1 AND tenant_id = $2 RETURNING user_id`,
      [id, user.tenantId, await hashPassword(password)],
    )
    if (!rows.length) return Response.json({ error: "User not found" }, { status: 404 })
    await queryPg("DELETE FROM sessions WHERE user_id = $1", [id])
    await logAudit(user, { action: "user.password_reset", entityType: "user", entityId: id, details: { generated } })
    return Response.json({ ok: true, temporaryPassword: generated ? password : undefined })
  } catch (e) {
    const authRes = authErrorResponse(e)
    if (authRes) return authRes
    console.error("POST /api/users/[id]/reset-password error:", e)
    return Response.json({ error: "Failed to reset password" }, { status: 500 })
  }
}
