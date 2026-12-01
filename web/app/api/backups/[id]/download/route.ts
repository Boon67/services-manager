/**
 * GET /api/backups/:id/download — owner only. Streams the dump file.
 * Backups contain all business data and password hashes; every download is audited.
 */

import { Readable } from "stream"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { openBackup } from "@/lib/backup"

export const dynamic = "force-dynamic"

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const { id } = await params
    const { row, size, stream } = await openBackup(id)
    await logAudit(user, { action: "backup.download", entityType: "backup", entityId: id, details: { filename: row.filename, sizeBytes: size } })
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(size),
        "Content-Disposition": `attachment; filename="${row.filename}"`,
        "Cache-Control": "no-store",
      },
    })
  } catch (e) {
    return handleRouteError(e, "GET /api/backups/[id]/download", "Download failed")
  }
}
