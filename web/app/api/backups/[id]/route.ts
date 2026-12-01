/** DELETE /api/backups/:id — owner only. Removes the file and its catalog entry. */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { deleteBackup } from "@/lib/backup"

export const dynamic = "force-dynamic"

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const { id } = await params
    const row = await deleteBackup(id)
    await logAudit(user, { action: "backup.delete", entityType: "backup", entityId: id, details: { filename: row.filename, kind: row.kind } })
    return Response.json({ ok: true })
  } catch (e) {
    return handleRouteError(e, "DELETE /api/backups/[id]", "Failed to delete backup")
  }
}
