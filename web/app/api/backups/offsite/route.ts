/**
 * GET   /api/backups/offsite — offsite settings and status (owner). Secrets are
 *                              never returned: only `secretSet` / `passphraseSet`.
 * PATCH /api/backups/offsite — partial update (owner). Send a secret as "" to
 *                              clear it; omit it to keep it.
 */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError, HttpError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { getOffsiteSettings, toPublicOffsite, updateOffsiteSettings, type OffsiteUpdate } from "@/lib/offsite"
import { checkFolderPath, cleanPrefix } from "@/lib/offsite-store"

export const dynamic = "force-dynamic"

const FREQUENCIES = ["EVERY_BACKUP", "DAILY", "WEEKLY"] as const

function text(v: unknown, label: string, max = 300): string | null {
  if (v === null || v === undefined || v === "") return null
  if (typeof v !== "string") throw new HttpError(400, `${label} must be text.`)
  const t = v.trim()
  if (t.length > max) throw new HttpError(400, `${label} is too long.`)
  return t || null
}

export async function GET() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    return Response.json(toPublicOffsite(await getOffsiteSettings()))
  } catch (e) {
    return handleRouteError(e, "GET /api/backups/offsite", "Failed to load offsite settings")
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const has = (k: string) => k in b
    const u: OffsiteUpdate = {}

    if (has("enabled")) u.enabled = b.enabled === true
    if (has("destination")) {
      if (b.destination !== "S3" && b.destination !== "FOLDER") throw new HttpError(400, "Destination must be S3 or FOLDER.")
      u.destination = b.destination
    }
    if (has("s3Endpoint")) {
      const ep = text(b.s3Endpoint, "Endpoint", 300)
      if (ep && !/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?\/?$/.test(ep)) throw new HttpError(400, "Endpoint must look like https://s3.us-west-004.backblazeb2.com")
      u.s3Endpoint = ep
    }
    if (has("s3Region")) u.s3Region = text(b.s3Region, "Region", 60)
    if (has("s3Bucket")) {
      const bucket = text(b.s3Bucket, "Bucket", 63)
      if (bucket && !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new HttpError(400, "Bucket names use lowercase letters, numbers, '.' and '-'.")
      u.s3Bucket = bucket
    }
    if (has("s3Prefix")) {
      try { u.s3Prefix = cleanPrefix(text(b.s3Prefix, "Prefix", 200) ?? "") } catch (e) { throw new HttpError(400, (e as Error).message) }
    }
    if (has("s3AccessKeyId")) u.s3AccessKeyId = text(b.s3AccessKeyId, "Access key ID", 200)
    if (has("s3SecretAccessKey")) u.s3SecretAccessKey = text(b.s3SecretAccessKey, "Secret access key", 500)
    if (has("folderPath")) {
      const f = text(b.folderPath, "Folder", 500)
      try { u.folderPath = f ? checkFolderPath(f) : null } catch (e) { throw new HttpError(400, (e as Error).message) }
    }
    if (has("passphrase")) {
      const p = typeof b.passphrase === "string" ? b.passphrase : ""
      if (p && p.length < 12) throw new HttpError(400, "Use a passphrase of at least 12 characters (a few random words works well).")
      if (p.length > 200) throw new HttpError(400, "Passphrase is too long.")
      u.passphrase = p || null
    }
    if (has("frequency")) {
      if (!FREQUENCIES.includes(b.frequency as (typeof FREQUENCIES)[number])) throw new HttpError(400, "Unknown frequency.")
      u.frequency = b.frequency as OffsiteUpdate["frequency"]
    }
    if (has("keepCount")) {
      const n = Number(b.keepCount)
      if (!Number.isInteger(n) || n < 1 || n > 365) throw new HttpError(400, "Keep must be between 1 and 365 backups.")
      u.keepCount = n
    }

    const after = await updateOffsiteSettings(u)
    // Never log secret values — only which fields changed.
    await logAudit(user, { action: "backup.offsite_update", entityType: "backup_schedule", details: { fields: Object.keys(u) } })
    return Response.json(toPublicOffsite(after))
  } catch (e) {
    return handleRouteError(e, "PATCH /api/backups/offsite", "Failed to save offsite settings")
  }
}
