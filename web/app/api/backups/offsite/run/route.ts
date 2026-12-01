/**
 * POST /api/backups/offsite/run — upload the newest backup now (owner).
 * Returns 202 immediately; the upload continues in the background and the
 * Backups page polls GET /api/backups/offsite for the result.
 */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { getOffsiteSettings, missingConfig, runOffsite } from "@/lib/offsite"
import { logError } from "@/lib/log"

export const dynamic = "force-dynamic"

export async function POST() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const s = await getOffsiteSettings()
    const missing = missingConfig(s)
    if (missing) return Response.json({ error: `Offsite backups aren't set up: ${missing}` }, { status: 409 })
    if (s.runningSince && Date.now() - Date.parse(s.runningSince) < 3 * 3600_000) {
      return Response.json({ error: "An offsite upload is already running." }, { status: 409 })
    }
    await logAudit(user, { action: "backup.offsite_run", entityType: "backup_schedule" })
    // Not awaited: status is recorded in offsite_settings either way.
    void runOffsite().catch((e) => logError("offsite run failed", e))
    return Response.json({ started: true }, { status: 202 })
  } catch (e) {
    return handleRouteError(e, "POST /api/backups/offsite/run", "Failed to start upload")
  }
}
