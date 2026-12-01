/**
 * Backups — owner only.
 *   GET  /api/backups — { backups, schedule, nextRunAt, disk, folder }
 *   POST /api/backups — make a backup now
 */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { backupDir, diskInfo, getSchedule, listBackups, nextRunAt, runBackup, syncCatalog } from "@/lib/backup"

export const dynamic = "force-dynamic"
// pg_dump can take a while on a big database.
export const maxDuration = 900

export async function GET() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    await syncCatalog()
    const schedule = await getSchedule()
    const [backups, disk, next] = await Promise.all([listBackups(), diskInfo(), nextRunAt(schedule)])
    return Response.json({ backups, schedule, nextRunAt: next, disk, folder: backupDir() })
  } catch (e) {
    return handleRouteError(e, "GET /api/backups", "Failed to load backups")
  }
}

export async function POST() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const row = await runBackup("MANUAL", user.userId)
    await logAudit(user, { action: "backup.create", entityType: "backup", entityId: row.backup_id, details: { filename: row.filename, sizeBytes: Number(row.size_bytes) } })
    return Response.json(row, { status: 201 })
  } catch (e) {
    return handleRouteError(e, "POST /api/backups", "Backup failed")
  }
}
