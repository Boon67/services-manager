/** PATCH /api/backups/schedule — owner only. { enabled, frequency, timeOfDay, dayOfWeek, keepCount } */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError, HttpError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { getSchedule, nextRunAt, pruneScheduled, updateSchedule } from "@/lib/backup"
import { BACKUP_FREQUENCIES, type BackupFrequency } from "@/lib/backup-schedule"

export const dynamic = "force-dynamic"

export async function PATCH(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const b = await req.json().catch(() => ({}))
    const before = await getSchedule()

    const enabled = b.enabled === undefined ? before.enabled : b.enabled === true
    const frequency = (b.frequency ?? before.frequency) as BackupFrequency
    if (!BACKUP_FREQUENCIES.includes(frequency)) throw new HttpError(400, "Unknown frequency.")
    const timeOfDay = String(b.timeOfDay ?? before.timeOfDay)
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(timeOfDay)) throw new HttpError(400, "Time must be HH:MM (24-hour).")
    const dayOfWeek = Number(b.dayOfWeek ?? before.dayOfWeek)
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) throw new HttpError(400, "Day of week must be 0–6.")
    const keepCount = Number(b.keepCount ?? before.keepCount)
    if (!Number.isInteger(keepCount) || keepCount < 1 || keepCount > 365) throw new HttpError(400, "Keep must be between 1 and 365 backups.")

    const after = await updateSchedule({ enabled, frequency, timeOfDay, dayOfWeek, keepCount })
    const pruned = keepCount < before.keepCount ? await pruneScheduled(keepCount) : 0
    const changes: Record<string, { from: unknown; to: unknown }> = {}
    for (const k of ["enabled", "frequency", "timeOfDay", "dayOfWeek", "keepCount"] as const) {
      if (before[k] !== after[k]) changes[k] = { from: before[k], to: after[k] }
    }
    await logAudit(user, { action: "backup.schedule_update", entityType: "backup_schedule", details: { ...changes, pruned } })
    return Response.json({ schedule: after, nextRunAt: await nextRunAt(after), pruned })
  } catch (e) {
    return handleRouteError(e, "PATCH /api/backups/schedule", "Failed to save schedule")
  }
}
