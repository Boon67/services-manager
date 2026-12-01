/** GET /api/backups/offsite/remote — backups currently at the offsite destination (owner). */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { describeError, getOffsiteSettings, listRemoteBackups, missingConfig, openStore } from "@/lib/offsite"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const s = await getOffsiteSettings()
    if (missingConfig(s)) return Response.json({ backups: [], error: null })
    try {
      return Response.json({ backups: await listRemoteBackups(openStore(s)), error: null })
    } catch (e) {
      return Response.json({ backups: [], error: describeError(e) })
    }
  } catch (e) {
    return handleRouteError(e, "GET /api/backups/offsite/remote", "Failed to list offsite backups")
  }
}
