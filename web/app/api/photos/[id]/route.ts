/**
 * PATCH  /api/photos/:id — change category, caption, or which equipment it shows (same address only)
 * DELETE /api/photos/:id — remove the photo and its files
 * Office roles: any photo. Technicians: their own uploads, for 24 hours.
 */

import { queryPg } from "@/lib/db"
import { requireAppUser } from "@/lib/auth"
import { handleRouteError, HttpError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { oneOf, str, assignments } from "@/lib/validate"
import { PHOTO_CATEGORIES, removePhotoFiles } from "@/lib/photos"
import { assertCanModify, getPhoto, resolveTarget } from "@/lib/photo-access"

export const dynamic = "force-dynamic"

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    const { id } = await params
    const photo = await getPhoto(user.tenantId, id)
    if (!photo) throw new HttpError(404, "Photo not found.")
    assertCanModify(user, photo)
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>
    let equipmentId: string | null | undefined
    if ("equipmentId" in b) {
      equipmentId = typeof b.equipmentId === "string" && b.equipmentId ? b.equipmentId : null
      if (equipmentId) await resolveTarget(user.tenantId, { locationId: photo.location_id, equipmentId })
    }
    const { sql, values } = assignments([
      ["category", "category" in b ? oneOf(b.category, "Category", PHOTO_CATEGORIES, { required: true }) : undefined],
      ["caption", "caption" in b ? str(b.caption, "Caption", { max: 500 }) : undefined],
      ["equipment_id", equipmentId],
    ], 3)
    if (!sql) throw new HttpError(400, "Nothing to update.")
    await queryPg(`UPDATE photos SET ${sql} WHERE photo_id = $1 AND tenant_id = $2`, [id, user.tenantId, ...values])
    await logAudit(user, { action: "photo.update", entityType: "photo", entityId: id, details: b })
    return Response.json(await getPhoto(user.tenantId, id))
  } catch (e) {
    return handleRouteError(e, "PATCH /api/photos/[id]", "Failed to update photo")
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    const { id } = await params
    const photo = await getPhoto(user.tenantId, id)
    if (!photo) throw new HttpError(404, "Photo not found.")
    assertCanModify(user, photo)
    await queryPg("DELETE FROM photos WHERE photo_id = $1 AND tenant_id = $2", [id, user.tenantId])
    await removePhotoFiles(id)
    await logAudit(user, { action: "photo.delete", entityType: "photo", entityId: id, details: { category: photo.category, locationId: photo.location_id } })
    return Response.json({ ok: true })
  } catch (e) {
    return handleRouteError(e, "DELETE /api/photos/[id]", "Failed to delete photo")
  }
}
