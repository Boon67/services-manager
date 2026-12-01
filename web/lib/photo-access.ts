/** Shared photo queries and permission checks. */

import { queryPg } from "@/lib/db"
import { HttpError } from "@/lib/errors"
import type { AppUser } from "@/lib/auth"

export const PHOTO_COLUMNS = `
  p.photo_id, p.customer_id, p.location_id, p.equipment_id, p.job_id, p.category, p.caption,
  p.taken_at, p.camera, p.gps_lat, p.gps_lng, p.width, p.height, p.size_bytes, p.original_filename,
  p.uploaded_at, p.uploaded_by, u.full_name AS uploaded_by_name,
  l.address,
  e.equipment_type, e.manufacturer, e.model, e.serial_number,
  j.job_type, j.created_at AS job_created_at`

export const PHOTO_JOINS = `
  FROM photos p
  JOIN service_locations l ON l.location_id = p.location_id
  LEFT JOIN users u ON u.user_id = p.uploaded_by
  LEFT JOIN equipment e ON e.equipment_id = p.equipment_id
  LEFT JOIN jobs j ON j.job_id = p.job_id`

export interface PhotoRow {
  photo_id: string
  customer_id: string
  location_id: string
  equipment_id: string | null
  job_id: string | null
  category: string
  caption: string | null
  // pg returns timestamptz columns as Date objects.
  taken_at: Date | null
  uploaded_by: string | null
  uploaded_at: Date
}

export async function getPhoto(tenantId: string, photoId: string): Promise<PhotoRow | null> {
  const rows = await queryPg<PhotoRow>(`SELECT ${PHOTO_COLUMNS} ${PHOTO_JOINS} WHERE p.photo_id = $1 AND p.tenant_id = $2`, [photoId, tenantId])
  return rows[0] ?? null
}

const OFFICE = ["DISPATCHER", "OFFICE_MANAGER", "OWNER"]
export const TECH_EDIT_WINDOW_MS = 24 * 60 * 60 * 1000

/** Office roles can change any photo; technicians only their own, within 24 hours of upload. */
export function assertCanModify(user: AppUser, photo: PhotoRow) {
  if (OFFICE.includes(user.role)) return
  const own = photo.uploaded_by === user.userId
  if (own && Date.now() - new Date(photo.uploaded_at).getTime() < TECH_EDIT_WINDOW_MS) return
  throw new HttpError(403, own ? "Photos can only be changed by the office after 24 hours." : "You can only change photos you uploaded.")
}

/**
 * Resolve where a photo belongs. Any of jobId / equipmentId / locationId may be
 * given; they must all agree on one service location of this tenant.
 */
export async function resolveTarget(
  tenantId: string,
  ids: { locationId?: string | null; equipmentId?: string | null; jobId?: string | null },
): Promise<{ customerId: string; locationId: string; equipmentId: string | null; jobId: string | null }> {
  let locationId = ids.locationId || null
  let customerId: string | null = null
  const agree = (loc: string, what: string) => {
    if (locationId && locationId !== loc) throw new HttpError(400, `That ${what} is at a different address.`)
    locationId = loc
  }
  if (ids.jobId) {
    const r = await queryPg<{ location_id: string; customer_id: string }>(
      "SELECT location_id, customer_id FROM jobs WHERE job_id = $1 AND tenant_id = $2", [ids.jobId, tenantId])
    if (!r[0]) throw new HttpError(404, "Job not found.")
    agree(r[0].location_id, "job")
  }
  if (ids.equipmentId) {
    const r = await queryPg<{ location_id: string }>(
      "SELECT location_id FROM equipment WHERE equipment_id = $1 AND tenant_id = $2", [ids.equipmentId, tenantId])
    if (!r[0]) throw new HttpError(404, "Equipment not found.")
    agree(r[0].location_id, "equipment")
  }
  if (!locationId) throw new HttpError(400, "Choose the address (or equipment / job) the photo belongs to.")
  const r = await queryPg<{ customer_id: string }>(
    "SELECT customer_id FROM service_locations WHERE location_id = $1 AND tenant_id = $2", [locationId, tenantId])
  if (!r[0]) throw new HttpError(404, "Address not found.")
  customerId = r[0].customer_id
  return { customerId, locationId, equipmentId: ids.equipmentId || null, jobId: ids.jobId || null }
}
