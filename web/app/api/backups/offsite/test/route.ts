/** POST /api/backups/offsite/test — check the saved destination: credentials, write access, passphrase (owner). */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { describeError, getOffsiteSettings, missingConfig, testDestination } from "@/lib/offsite"

export const dynamic = "force-dynamic"

export async function POST() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const s = await getOffsiteSettings()
    const missing = missingConfig(s)
    if (missing) return Response.json({ ok: false, error: missing }, { status: 409 })
    try {
      const r = await testDestination(s, s.passphrase!)
      await logAudit(user, { action: "backup.offsite_test", entityType: "backup_schedule", details: { ok: true, destination: r.label } })
      return Response.json({ ok: true, ...r })
    } catch (e) {
      const error = describeError(e)
      await logAudit(user, { action: "backup.offsite_test", entityType: "backup_schedule", details: { ok: false, error } })
      return Response.json({ ok: false, error }, { status: 502 })
    }
  } catch (e) {
    return handleRouteError(e, "POST /api/backups/offsite/test", "Connection test failed")
  }
}
