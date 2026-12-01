/**
 * Photos of equipment, model/serial plates and sites.
 *   GET  /api/photos?customerId=|locationId=|equipmentId=|jobId=  — newest first (any signed-in role)
 *   POST /api/photos — multipart form: file, plus locationId and/or equipmentId and/or jobId,
 *                      category, caption, takenAt (ISO, fallback when the photo has no EXIF date).
 *                      One photo per request, up to 25 MB.
 */

import { randomUUID } from "crypto"
import { queryPg } from "@/lib/db"
import { requireAppUser } from "@/lib/auth"
import { handleRouteError, HttpError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { oneOf, str } from "@/lib/validate"
import { MAX_PHOTO_BYTES, PHOTO_CATEGORIES, readMeta, removePhotoFiles, storePhoto } from "@/lib/photos"
import { PHOTO_COLUMNS, PHOTO_JOINS, resolveTarget } from "@/lib/photo-access"

export const dynamic = "force-dynamic"

const UUID = /^[0-9a-f-]{36}$/i

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    const sp = new URL(req.url).searchParams
    const filters: [string, string][] = [
      ["p.customer_id", "customerId"], ["p.location_id", "locationId"], ["p.equipment_id", "equipmentId"], ["p.job_id", "jobId"],
    ]
    const where = ["p.tenant_id = $1"]
    const params: unknown[] = [user.tenantId]
    for (const [col, key] of filters) {
      const v = sp.get(key)
      if (!v) continue
      if (!UUID.test(v)) throw new HttpError(400, `${key} is invalid.`)
      params.push(v)
      where.push(`${col} = $${params.length}`)
    }
    if (params.length === 1) throw new HttpError(400, "Give a customerId, locationId, equipmentId or jobId.")
    const rows = await queryPg(
      `SELECT ${PHOTO_COLUMNS} ${PHOTO_JOINS} WHERE ${where.join(" AND ")}
       ORDER BY COALESCE(p.taken_at, p.uploaded_at) DESC LIMIT 1000`,
      params,
    )
    return Response.json(rows)
  } catch (e) {
    return handleRouteError(e, "GET /api/photos", "Failed to load photos")
  }
}

export async function POST(req: Request) {
  let photoId: string | null = null
  try {
    const user = await requireAppUser()
    let form: FormData
    try {
      form = await req.formData()
    } catch {
      throw new HttpError(400, "Send the photo as multipart/form-data.")
    }
    const file = form.get("file")
    if (!(file instanceof File) || file.size === 0) throw new HttpError(400, "Attach a photo file.")
    if (file.size > MAX_PHOTO_BYTES) throw new HttpError(413, "Photos must be under 25 MB.")
    const field = (k: string) => {
      const v = form.get(k)
      return typeof v === "string" && v.trim() ? v.trim() : null
    }
    for (const k of ["locationId", "equipmentId", "jobId"]) {
      const v = field(k)
      if (v && !UUID.test(v)) throw new HttpError(400, `${k} is invalid.`)
    }
    const target = await resolveTarget(user.tenantId, { locationId: field("locationId"), equipmentId: field("equipmentId"), jobId: field("jobId") })
    const category = oneOf(field("category") ?? "EQUIPMENT", "Category", PHOTO_CATEGORIES, { required: true })!
    const caption = str(field("caption"), "Caption", { max: 500 })
    const fallbackTaken = field("takenAt")
    const fallbackDate = fallbackTaken && !Number.isNaN(Date.parse(fallbackTaken)) && Date.parse(fallbackTaken) < Date.now() + 86_400_000 ? new Date(fallbackTaken) : null

    const buf = Buffer.from(await file.arrayBuffer())
    const meta = await readMeta(buf)
    photoId = randomUUID()
    const stored = await storePhoto(photoId, buf)

    await queryPg(
      `INSERT INTO photos (photo_id, tenant_id, customer_id, location_id, equipment_id, job_id, category, caption,
                           taken_at, camera, gps_lat, gps_lng, width, height, size_bytes, original_filename, uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [photoId, user.tenantId, target.customerId, target.locationId, target.equipmentId, target.jobId, category, caption,
        meta.takenAt ?? fallbackDate, meta.camera, meta.gpsLat, meta.gpsLng, stored.width, stored.height, stored.sizeBytes,
        (file.name || "").slice(0, 200) || null, user.userId],
    )
    await logAudit(user, { action: "photo.upload", entityType: "photo", entityId: photoId, details: { category, equipmentId: target.equipmentId, jobId: target.jobId } })
    const created = photoId
    photoId = null
    return Response.json({ photoId: created, width: stored.width, height: stored.height, takenAt: meta.takenAt ?? fallbackDate, camera: meta.camera, hasGps: meta.gpsLat !== null }, { status: 201 })
  } catch (e) {
    if (photoId) await removePhotoFiles(photoId).catch(() => {})
    return handleRouteError(e, "POST /api/photos", "Failed to upload photo")
  }
}
