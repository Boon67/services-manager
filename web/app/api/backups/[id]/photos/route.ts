/** GET /api/backups/:id/photos — owner only. The backup's photo snapshot as a .tar. Audited. */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { openPhotoSnapshot } from "@/lib/backup"

export const dynamic = "force-dynamic"

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const { id } = await params
    const { row, stream } = await openPhotoSnapshot(id)
    const name = row.filename.replace(/\.dump$/, "_photos.tar")
    await logAudit(user, { action: "backup.download_photos", entityType: "backup", entityId: id, details: { filename: name, photos: row.photo_count } })
    return new Response(stream, {
      headers: { "Content-Type": "application/x-tar", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
    })
  } catch (e) {
    return handleRouteError(e, "GET /api/backups/[id]/photos", "Download failed")
  }
}
