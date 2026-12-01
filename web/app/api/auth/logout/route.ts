/** POST /api/auth/logout — end the current session and clear the cookie. */

import { cookies } from "next/headers"
import { requireAppUser, revokeCurrentSession, SESSION_COOKIE } from "@/lib/auth"
import { logAudit } from "@/lib/audit"

export const dynamic = "force-dynamic"

export async function POST() {
  try {
    const user = await requireAppUser({ allowPasswordChangePending: true }).catch(() => null)
    if (user) await logAudit(user, { action: "auth.logout", entityType: "user", entityId: user.userId })
    await revokeCurrentSession()
  } catch (e) {
    console.error("POST /api/auth/logout error:", e)
  }
  ;(await cookies()).delete(SESSION_COOKIE)
  return Response.json({ ok: true })
}
