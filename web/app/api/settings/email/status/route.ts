/** GET /api/settings/email/status — `{ ready }`: whether invoice email can be sent. Office roles. */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { getEmailSettings, isReady } from "@/lib/email"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["DISPATCHER", "OFFICE_MANAGER", "OWNER"])
    return Response.json({ ready: isReady(await getEmailSettings()) })
  } catch (e) {
    return handleRouteError(e, "GET /api/settings/email/status", "Failed to load email status")
  }
}
