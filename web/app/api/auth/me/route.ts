/** GET /api/auth/me — the signed-in user (also works while a password change is pending). */

import { requireAppUser, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    return Response.json(await requireAppUser({ allowPasswordChangePending: true }))
  } catch (e) {
    const authRes = authErrorResponse(e)
    if (authRes) return authRes
    console.error("GET /api/auth/me error:", e)
    return Response.json({ error: "Failed to load session" }, { status: 500 })
  }
}
