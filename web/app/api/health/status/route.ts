/** GET /api/health/status — problems that need attention (backups, offsite, email, disk). Office manager / owner. */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { currentProblems } from "@/lib/health"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    return Response.json({ problems: await currentProblems() })
  } catch (e) {
    return handleRouteError(e, "GET /api/health/status", "Failed to check health")
  }
}
