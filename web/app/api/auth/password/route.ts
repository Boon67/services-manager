/**
 * POST /api/auth/password — change your own password.
 * Body: { currentPassword, newPassword }. Signs out your other sessions.
 */

import { queryPg } from "@/lib/db"
import { requireAppUser, authErrorResponse, revokeUserSessions } from "@/lib/auth"
import { hashPassword, verifyPassword, validatePassword } from "@/lib/password"
import { logAudit } from "@/lib/audit"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  try {
    const user = await requireAppUser({ allowPasswordChangePending: true })
    const body = await request.json().catch(() => ({}))

    const rows = await queryPg<{ password_hash: string | null }>(
      "SELECT password_hash FROM users WHERE user_id = $1",
      [user.userId],
    )
    if (!(await verifyPassword(String(body.currentPassword ?? ""), rows[0]?.password_hash))) {
      return Response.json({ error: "Current password is incorrect." }, { status: 400 })
    }
    const invalid = validatePassword(body.newPassword)
    if (invalid) return Response.json({ error: invalid }, { status: 400 })
    if (body.newPassword === body.currentPassword) {
      return Response.json({ error: "New password must be different from the current one." }, { status: 400 })
    }

    await queryPg(
      `UPDATE users SET password_hash = $2, must_change_password = false, password_changed_at = now()
        WHERE user_id = $1`,
      [user.userId, await hashPassword(body.newPassword)],
    )
    await revokeUserSessions(user.userId, true)
    await logAudit(user, { action: "auth.password_change", entityType: "user", entityId: user.userId })
    return Response.json({ ok: true })
  } catch (e) {
    const authRes = authErrorResponse(e)
    if (authRes) return authRes
    console.error("POST /api/auth/password error:", e)
    return Response.json({ error: "Failed to change password" }, { status: 500 })
  }
}
