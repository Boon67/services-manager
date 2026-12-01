/**
 * Photo storage. Uploads are auto-rotated, resized to at most 2560 px on the
 * long side and re-encoded as JPEG (which also drops all embedded metadata
 * from the stored file — the useful bits are read first and kept in the
 * `photos` row). A 480 px thumbnail is stored beside each one.
 */

import { promises as fs, createReadStream } from "fs"
import path from "path"
import sharp from "sharp"
import exifr from "exifr"
import { HttpError } from "@/lib/errors"

export const PHOTO_CATEGORIES = ["EQUIPMENT", "MODEL_PLATE", "SITE", "PROBLEM", "COMPLETED_WORK", "OTHER"] as const
export type PhotoCategory = (typeof PHOTO_CATEGORIES)[number]

export const MAX_PHOTO_BYTES = 25 * 1024 * 1024
const MAX_EDGE = 2560
const THUMB_EDGE = 480

export function photoDir(): string {
  return process.env.SM_PHOTO_DIR || "/var/lib/services-manager/photos"
}

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function photoFile(photoId: string, size: "full" | "thumb"): string {
  if (!ID_RE.test(photoId)) throw new HttpError(400, "Invalid photo id.")
  return path.join(/* turbopackIgnore: true */ photoDir(), `${photoId}${size === "thumb" ? "_t" : ""}.jpg`)
}

export interface PhotoMeta {
  takenAt: Date | null
  camera: string | null
  gpsLat: number | null
  gpsLng: number | null
}

/** Pull date taken, camera and GPS from EXIF. Never throws — bad metadata just means nulls. */
export async function readMeta(buf: Buffer): Promise<PhotoMeta> {
  const out: PhotoMeta = { takenAt: null, camera: null, gpsLat: null, gpsLng: null }
  try {
    const x = await exifr.parse(buf, { gps: true, tiff: true, exif: true, pick: ["DateTimeOriginal", "CreateDate", "Make", "Model", "latitude", "longitude"] })
    if (!x) return out
    const d = x.DateTimeOriginal ?? x.CreateDate
    // A camera date in the future or before digital cameras is junk.
    if (d instanceof Date && !Number.isNaN(d.getTime()) && d.getFullYear() > 1995 && d.getTime() < Date.now() + 86_400_000) out.takenAt = d
    const camera = [x.Make, x.Model].filter((s) => typeof s === "string" && s.trim()).map((s: string) => s.trim())
    // "Apple iPhone 15" rather than "Apple Apple iPhone 15".
    if (camera.length === 2 && camera[1].toLowerCase().startsWith(camera[0].toLowerCase())) camera.shift()
    out.camera = camera.join(" ").slice(0, 120) || null
    if (Number.isFinite(x.latitude) && Number.isFinite(x.longitude) && Math.abs(x.latitude) <= 90 && Math.abs(x.longitude) <= 180) {
      out.gpsLat = Math.round(x.latitude * 1e6) / 1e6
      out.gpsLng = Math.round(x.longitude * 1e6) / 1e6
    }
  } catch {
    // ignore
  }
  return out
}

// Memory bounds. Decoding a 120-megapixel image takes ~480 MB, so only two
// photos are processed at once (others wait their turn), libvips threads are
// capped, and its operation cache is off — the service has a 2 GB MemoryMax.
sharp.cache(false)
sharp.concurrency(2)
const MAX_PARALLEL = 2
let running = 0
const waiting: (() => void)[] = []
async function withPhotoSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve))
  running++
  try {
    return await fn()
  } finally {
    running--
    waiting.shift()?.()
  }
}

/** Resize + store. Returns the stored dimensions and size. Cleans up on failure. */
export async function storePhoto(photoId: string, buf: Buffer): Promise<{ width: number; height: number; sizeBytes: number }> {
  return withPhotoSlot(() => processPhoto(photoId, buf))
}

async function processPhoto(photoId: string, buf: Buffer): Promise<{ width: number; height: number; sizeBytes: number }> {
  await fs.mkdir(photoDir(), { recursive: true, mode: 0o700 })
  const full = photoFile(photoId, "full")
  const thumb = photoFile(photoId, "thumb")
  try {
    const img = sharp(buf, { failOn: "error", limitInputPixels: 120_000_000 }).rotate()
    const info = await img.clone()
      .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85, mozjpeg: true })
      .toFile(full)
    await img.clone().resize({ width: THUMB_EDGE, height: THUMB_EDGE, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 75 }).toFile(thumb)
    await Promise.all([fs.chmod(full, 0o600), fs.chmod(thumb, 0o600)])
    return { width: info.width, height: info.height, sizeBytes: info.size }
  } catch (e) {
    await removePhotoFiles(photoId)
    if (e instanceof HttpError) throw e
    throw new HttpError(400, "That file isn't a photo we can read. Use JPEG, PNG or WebP (on iPhone, HEIC photos are converted automatically when uploaded from the browser or app).")
  }
}

export async function removePhotoFiles(photoId: string) {
  await Promise.all([fs.rm(photoFile(photoId, "full"), { force: true }), fs.rm(photoFile(photoId, "thumb"), { force: true })])
}

export async function openPhoto(photoId: string, size: "full" | "thumb") {
  const file = photoFile(photoId, size)
  try {
    const { size: bytes } = await fs.stat(file)
    return { bytes, stream: createReadStream(file) }
  } catch {
    throw new HttpError(404, "Photo file is missing.")
  }
}
