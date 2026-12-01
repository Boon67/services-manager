/**
 * Offsite backups: copy the newest local backup (database dump + the photos
 * it references) to an S3-compatible bucket or a USB folder, encrypted with
 * the owner's passphrase (lib/offsite-crypto.ts).
 *
 * Layout at the destination (under the prefix):
 *   services-manager.json             KDF salt + passphrase check (not secret)
 *   photos/<uuid>.jpg.enc             each photo file once; photos never change,
 *   photos/<uuid>_t.jpg.enc           so later runs only upload new ones
 *   db/<backup>.photos.json.enc       the photo files that backup refers to
 *   db/<backup>.dump.enc              uploaded last: its presence marks a complete copy
 *
 * Retention keeps the newest `keep_count` dumps; a photo is deleted from the
 * destination only when no kept dump refers to it and it's no longer live.
 *
 * Runs from the 15-minute backup timer (`runOffsiteIfDue`), or on demand from
 * the Backups page. `running_since` keeps runs from overlapping.
 */

import fs from "node:fs/promises"
import path from "node:path"
import { queryPg } from "@/lib/db"
import { HttpError } from "@/lib/errors"
import { backupDir, backupPath, photoSnapshotPath } from "@/lib/backup"
import { photoDir } from "@/lib/photos"
import { decryptSecret, encryptSecret } from "@/lib/secrets"
import {
  decryptBuffer, decryptFile, encryptBuffer, encryptFile, newManifest, unlockManifest, type DestinationManifest,
} from "@/lib/offsite-crypto"
import { checkFolderPath, cleanPrefix, folderStore, s3Store, type Store } from "@/lib/offsite-store"

export type OffsiteFrequency = "EVERY_BACKUP" | "DAILY" | "WEEKLY"

export interface OffsiteSettings {
  enabled: boolean
  destination: "S3" | "FOLDER"
  s3Endpoint: string | null
  s3Region: string | null
  s3Bucket: string | null
  s3Prefix: string
  s3AccessKeyId: string | null
  s3SecretAccessKey: string | null
  folderPath: string | null
  passphrase: string | null
  frequency: OffsiteFrequency
  keepCount: number
  runningSince: string | null
  lastRunAt: string | null
  lastStatus: "OK" | "FAILED" | null
  lastError: string | null
  lastSuccessAt: string | null
  lastBackupFilename: string | null
  lastBytesUploaded: number | null
}

export type PublicOffsiteSettings = Omit<OffsiteSettings, "s3SecretAccessKey" | "passphrase"> & {
  secretSet: boolean
  passphraseSet: boolean
  ready: boolean
}

const MANIFEST_KEY = "services-manager.json"
const DUMP_RE = /^db\/(services_manager_[A-Za-z0-9_-]+\.dump)\.enc$/
const PHOTO_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(_t)?\.jpg$/
const STALE_RUN_MS = 3 * 60 * 60 * 1000

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

export async function getOffsiteSettings(): Promise<OffsiteSettings> {
  const r = (await queryPg<Record<string, unknown>>("SELECT * FROM offsite_settings WHERE id"))[0] ?? {}
  return {
    enabled: !!r.enabled,
    destination: ((r.destination as string) ?? "S3") as OffsiteSettings["destination"],
    s3Endpoint: (r.s3_endpoint as string) ?? null,
    s3Region: (r.s3_region as string) ?? null,
    s3Bucket: (r.s3_bucket as string) ?? null,
    s3Prefix: (r.s3_prefix as string) ?? "services-manager",
    s3AccessKeyId: (r.s3_access_key_id as string) ?? null,
    s3SecretAccessKey: decryptSecret((r.s3_secret_access_key as string) ?? null),
    folderPath: (r.folder_path as string) ?? null,
    passphrase: decryptSecret((r.passphrase as string) ?? null),
    frequency: ((r.frequency as string) ?? "EVERY_BACKUP") as OffsiteFrequency,
    keepCount: Number(r.keep_count ?? 30),
    runningSince: iso(r.running_since),
    lastRunAt: iso(r.last_run_at),
    lastStatus: (r.last_status as OffsiteSettings["lastStatus"]) ?? null,
    lastError: (r.last_error as string) ?? null,
    lastSuccessAt: iso(r.last_success_at),
    lastBackupFilename: (r.last_backup_filename as string) ?? null,
    lastBytesUploaded: r.last_bytes_uploaded === null || r.last_bytes_uploaded === undefined ? null : Number(r.last_bytes_uploaded),
  }
}

/** What's missing before offsite can run, or null if it's fully configured. */
export function missingConfig(s: OffsiteSettings): string | null {
  if (!s.passphrase) return "Set an encryption passphrase."
  if (s.destination === "FOLDER") return s.folderPath ? null : "Choose the backup folder."
  if (!s.s3Bucket) return "Enter the bucket name."
  if (!s.s3AccessKeyId || !s.s3SecretAccessKey) return "Enter the access key ID and secret."
  return null
}

export function toPublicOffsite(s: OffsiteSettings): PublicOffsiteSettings {
  const { s3SecretAccessKey, passphrase, ...rest } = s
  return { ...rest, secretSet: !!s3SecretAccessKey, passphraseSet: !!passphrase, ready: missingConfig(s) === null }
}

export interface OffsiteUpdate {
  enabled?: boolean
  destination?: "S3" | "FOLDER"
  s3Endpoint?: string | null
  s3Region?: string | null
  s3Bucket?: string | null
  s3Prefix?: string
  s3AccessKeyId?: string | null
  s3SecretAccessKey?: string | null
  folderPath?: string | null
  passphrase?: string | null
  frequency?: OffsiteFrequency
  keepCount?: number
}

const COLUMN: Record<keyof OffsiteUpdate, string> = {
  enabled: "enabled", destination: "destination", s3Endpoint: "s3_endpoint", s3Region: "s3_region", s3Bucket: "s3_bucket",
  s3Prefix: "s3_prefix", s3AccessKeyId: "s3_access_key_id", s3SecretAccessKey: "s3_secret_access_key",
  folderPath: "folder_path", passphrase: "passphrase", frequency: "frequency", keepCount: "keep_count",
}

export async function updateOffsiteSettings(u: OffsiteUpdate): Promise<OffsiteSettings> {
  const sets: string[] = []
  const values: unknown[] = []
  for (const [k, v] of Object.entries(u) as [keyof OffsiteUpdate, unknown][]) {
    if (v === undefined) continue
    const stored = k === "s3SecretAccessKey" || k === "passphrase" ? encryptSecret(v as string | null) : v
    values.push(stored)
    sets.push(`${COLUMN[k]} = $${values.length}`)
  }
  if (sets.length) await queryPg(`UPDATE offsite_settings SET ${sets.join(", ")}, updated_at = now() WHERE id`, values)
  const after = await getOffsiteSettings()
  if (after.enabled && missingConfig(after)) {
    await queryPg("UPDATE offsite_settings SET enabled = false WHERE id")
    throw new HttpError(400, `Can't turn offsite backups on yet: ${missingConfig(after)}`)
  }
  return after
}

// ---------------------------------------------------------------------------
// Destination access (also used by the disaster-recovery CLI with no database)
// ---------------------------------------------------------------------------

export interface DestinationConfig {
  destination: "S3" | "FOLDER"
  s3Endpoint?: string | null
  s3Region?: string | null
  s3Bucket?: string | null
  s3Prefix?: string | null
  s3AccessKeyId?: string | null
  s3SecretAccessKey?: string | null
  folderPath?: string | null
}

export function openStore(c: DestinationConfig): Store {
  const prefix = cleanPrefix(c.s3Prefix ?? "services-manager")
  if (c.destination === "FOLDER") {
    if (!c.folderPath) throw new Error("No backup folder is set.")
    return folderStore(checkFolderPath(c.folderPath), prefix)
  }
  if (!c.s3Bucket || !c.s3AccessKeyId || !c.s3SecretAccessKey) throw new Error("The bucket, access key ID and secret are required.")
  return s3Store({
    endpoint: c.s3Endpoint?.trim() || null, region: c.s3Region?.trim() || null, bucket: c.s3Bucket.trim(), prefix,
    accessKeyId: c.s3AccessKeyId.trim(), secretAccessKey: c.s3SecretAccessKey,
  })
}

async function readManifest(store: Store): Promise<DestinationManifest | null> {
  const buf = await store.getBuffer(MANIFEST_KEY)
  if (!buf) return null
  try {
    return JSON.parse(buf.toString("utf8")) as DestinationManifest
  } catch {
    throw new Error("services-manager.json at the destination is damaged.")
  }
}

/** Key for the destination, creating its manifest the first time if allowed. */
export async function unlock(store: Store, passphrase: string, create: boolean): Promise<Buffer> {
  const existing = await readManifest(store)
  if (existing) return unlockManifest(existing, passphrase)
  if (!create) throw new Error(`No Services Manager backups found at ${store.label}.`)
  const { manifest, key } = newManifest(passphrase)
  await store.putBuffer(MANIFEST_KEY, Buffer.from(JSON.stringify(manifest, null, 2)))
  return key
}

export interface RemoteBackup { filename: string; sizeBytes: number; uploadedAt: string | null }

export async function listRemoteBackups(store: Store): Promise<RemoteBackup[]> {
  const objs = await store.list("db/")
  return objs
    .map((o) => ({ m: DUMP_RE.exec(o.key), o }))
    .filter((x): x is { m: RegExpExecArray; o: typeof x.o } => !!x.m)
    .map(({ m, o }) => ({ filename: m[1], sizeBytes: o.size, uploadedAt: o.modified }))
    .sort((a, b) => b.filename.localeCompare(a.filename)) // names start with a UTC timestamp
}

async function remotePhotoList(store: Store, key: Buffer, filename: string): Promise<string[]> {
  const sealed = await store.getBuffer(`db/${filename}.photos.json.enc`)
  if (!sealed) return []
  const list = JSON.parse(decryptBuffer(key, sealed).toString("utf8")) as unknown
  if (!Array.isArray(list) || !list.every((f) => typeof f === "string" && PHOTO_RE.test(f))) {
    throw new Error(`The photo list for ${filename} is invalid.`)
  }
  return list
}

/** Check credentials, write access and passphrase. Leaves the destination as it was (apart from the manifest on first use). */
export async function testDestination(c: DestinationConfig, passphrase: string): Promise<{ label: string; backups: number; isNew: boolean }> {
  const store = openStore(c)
  const probe = `probe-${Date.now()}.txt`
  await store.putBuffer(probe, Buffer.from("services-manager connection test"))
  const back = await store.getBuffer(probe)
  await store.remove([probe])
  if (!back) throw new Error("Wrote a test file but couldn't read it back.")
  const isNew = !(await readManifest(store))
  await unlock(store, passphrase, true)
  return { label: store.label, backups: (await listRemoteBackups(store)).length, isNew }
}

// ---------------------------------------------------------------------------
// Upload run
// ---------------------------------------------------------------------------

async function tmpDir(): Promise<string> {
  const dir = path.join(/* turbopackIgnore: true */ backupDir(), ".offsite-tmp")
  await fs.rm(dir, { recursive: true, force: true })
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  return dir
}

/** Photo files that belong to a backup: its snapshot folder, else the live folder. */
async function localPhotosFor(filename: string): Promise<{ dir: string; files: string[] }> {
  for (const dir of [photoSnapshotPath(filename), photoDir()]) {
    try {
      return { dir, files: (await fs.readdir(/* turbopackIgnore: true */ dir)).filter((f) => PHOTO_RE.test(f)).sort() }
    } catch {
      // try the next one
    }
  }
  return { dir: photoDir(), files: [] }
}

export interface OffsiteResult { filename: string; bytesUploaded: number; photosUploaded: number; pruned: number; skipped: boolean }

async function claimRun(): Promise<boolean> {
  const rows = await queryPg(
    `UPDATE offsite_settings SET running_since = now()
      WHERE id AND (running_since IS NULL OR running_since < now() - ($1 || ' milliseconds')::interval)
      RETURNING id`,
    [String(STALE_RUN_MS)],
  )
  return rows.length > 0
}

async function finishRun(result: { ok: true; r: OffsiteResult } | { ok: false; error: string }) {
  if (result.ok) {
    await queryPg(
      `UPDATE offsite_settings SET running_since = NULL, last_run_at = now(), last_status = 'OK', last_error = NULL,
              last_success_at = now(), last_backup_filename = $1, last_bytes_uploaded = $2 WHERE id`,
      [result.r.filename, result.r.bytesUploaded],
    )
  } else {
    await queryPg(
      "UPDATE offsite_settings SET running_since = NULL, last_run_at = now(), last_status = 'FAILED', last_error = $1 WHERE id",
      [result.error.slice(0, 1000)],
    )
  }
}

/** Upload the newest local backup now. Throws if a run is already in progress or nothing is configured. */
export async function runOffsite(): Promise<OffsiteResult> {
  const s = await getOffsiteSettings()
  const missing = missingConfig(s)
  if (missing) throw new HttpError(409, `Offsite backups aren't set up: ${missing}`)
  if (!(await claimRun())) throw new HttpError(409, "An offsite upload is already running.")
  try {
    const r = await upload(s)
    await finishRun({ ok: true, r })
    return r
  } catch (e) {
    const msg = describeError(e)
    await finishRun({ ok: false, error: msg })
    throw new HttpError(502, msg)
  }
}

async function upload(s: OffsiteSettings): Promise<OffsiteResult> {
  const latest = (await queryPg<{ backup_id: string; filename: string }>(
    "SELECT backup_id, filename FROM backups WHERE status = 'OK' ORDER BY created_at DESC LIMIT 1",
  ))[0]
  if (!latest) throw new Error("There is no local backup to upload yet.")
  const dumpPath = backupPath(latest.filename)
  await fs.access(dumpPath).catch(() => { throw new Error(`The newest backup file ${latest.filename} is missing from the backup folder.`) })

  const store = openStore(s)
  const key = await unlock(store, s.passphrase!, true)
  const tmp = await tmpDir()
  let bytes = 0
  let photosUploaded = 0
  try {
    const remote = await listRemoteBackups(store)
    const already = remote.some((b) => b.filename === latest.filename)
    if (!already) {
      // 1. Photos that aren't there yet.
      const { dir, files } = await localPhotosFor(latest.filename)
      const have = new Set((await store.list("photos/")).map((o) => o.key.replace(/^photos\//, "").replace(/\.enc$/, "")))
      for (const f of files) {
        if (have.has(f)) continue
        const enc = path.join(/* turbopackIgnore: true */ tmp, `${f}.enc`)
        try {
          await encryptFile(key, path.join(/* turbopackIgnore: true */ dir, f), enc)
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "ENOENT") continue // deleted since the snapshot
          throw e
        }
        bytes += (await fs.stat(enc)).size
        await store.putFile(`photos/${f}.enc`, enc)
        await fs.rm(enc)
        photosUploaded++
      }
      // 2. The photo list, then 3. the dump — last, so a dump at the destination means a complete copy.
      const list = encryptBuffer(key, Buffer.from(JSON.stringify(files)))
      await store.putBuffer(`db/${latest.filename}.photos.json.enc`, list)
      bytes += list.length
      const encDump = path.join(/* turbopackIgnore: true */ tmp, `${latest.filename}.enc`)
      await encryptFile(key, dumpPath, encDump)
      bytes += (await fs.stat(encDump)).size
      await store.putFile(`db/${latest.filename}.enc`, encDump)
    }
    await queryPg("UPDATE backups SET offsite_at = COALESCE(offsite_at, now()) WHERE backup_id = $1", [latest.backup_id])
    const pruned = await prune(store, key, s.keepCount)
    return { filename: latest.filename, bytesUploaded: bytes, photosUploaded, pruned, skipped: already }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
}

/** Keep the newest `keep` dumps; then drop photos nothing kept (or live) refers to. Returns dumps removed. */
async function prune(store: Store, key: Buffer, keep: number): Promise<number> {
  const remote = await listRemoteBackups(store)
  const old = remote.slice(keep)
  if (old.length) {
    await store.remove(old.flatMap((b) => [`db/${b.filename}.enc`, `db/${b.filename}.photos.json.enc`]))
  }
  const referenced = new Set<string>()
  for (const b of remote.slice(0, keep)) for (const f of await remotePhotoList(store, key, b.filename)) referenced.add(f)
  for (const f of (await fs.readdir(/* turbopackIgnore: true */ photoDir()).catch(() => [] as string[]))) referenced.add(f)
  const orphans = (await store.list("photos/"))
    .map((o) => o.key)
    .filter((k) => /\.enc$/.test(k) && !referenced.has(k.replace(/^photos\//, "").replace(/\.enc$/, "")))
  if (orphans.length) await store.remove(orphans)
  return old.length
}

/** Called by the backup timer after its own work. */
export async function runOffsiteIfDue(now = Date.now()): Promise<"ran" | "not-due" | "disabled" | "failed"> {
  const s = await getOffsiteSettings()
  if (!s.enabled || missingConfig(s)) return "disabled"
  const pending = await queryPg("SELECT 1 FROM backups WHERE status = 'OK' AND offsite_at IS NULL AND created_at = (SELECT max(created_at) FROM backups WHERE status = 'OK')")
  if (!pending.length) return "not-due"
  const since = (t: string | null) => (t ? now - Date.parse(t) : Infinity)
  const HOUR = 3600_000
  if (s.frequency === "DAILY" && since(s.lastSuccessAt) < 23 * HOUR) return "not-due"
  if (s.frequency === "WEEKLY" && since(s.lastSuccessAt) < 6.9 * 24 * HOUR) return "not-due"
  // After a failure, wait an hour rather than retrying every 15 minutes.
  if (s.lastStatus === "FAILED" && since(s.lastRunAt) < HOUR) return "not-due"
  try {
    await runOffsite()
    return "ran"
  } catch {
    return "failed"
  }
}

export function describeError(e: unknown): string {
  const err = e as { name?: string; message?: string; code?: string; $metadata?: { httpStatusCode?: number } }
  const status = err?.$metadata?.httpStatusCode
  if (err?.name === "InvalidAccessKeyId" || err?.name === "SignatureDoesNotMatch" || status === 403 || err?.name === "AccessDenied") {
    return "The storage provider rejected the access key or secret (or the key isn't allowed to use this bucket)."
  }
  if (err?.name === "NoSuchBucket") return "That bucket doesn't exist (check the name and the endpoint/region)."
  if (err?.code === "ENOTFOUND" || err?.code === "ECONNREFUSED" || err?.code === "ETIMEDOUT") return `Couldn't reach the storage endpoint (${err.code}).`
  if (err?.code === "ENOENT") return `Folder not found: ${err.message ?? ""}. Is the drive plugged in and mounted?`
  if (err?.code === "EACCES" || err?.code === "EROFS") return "The app can't write to that folder (permissions, or the drive is read-only)."
  if (err?.code === "ENOSPC") return "The destination drive is full."
  return err?.message || String(e)
}

// ---------------------------------------------------------------------------
// Fetch (disaster recovery)
// ---------------------------------------------------------------------------

/**
 * Download and decrypt a backup into `destDir` as <name>.dump plus
 * <name>.photos/, the layout deploy/restore.sh expects.
 */
export async function fetchBackup(
  store: Store, passphrase: string, filename: string, destDir: string, onProgress?: (msg: string) => void,
): Promise<{ dump: string; photos: number }> {
  if (!/^services_manager_[A-Za-z0-9_-]+\.dump$/.test(filename)) throw new Error("Invalid backup name.")
  const key = await unlock(store, passphrase, false)
  await fs.mkdir(destDir, { recursive: true, mode: 0o700 })
  const dump = path.join(destDir, filename)
  const photosDir = dump.replace(/\.dump$/, ".photos")
  const tmp = path.join(destDir, `.fetch-${process.pid}`)
  await fs.mkdir(tmp, { recursive: true, mode: 0o700 })
  try {
    onProgress?.(`Downloading ${filename}…`)
    await store.getFile(`db/${filename}.enc`, path.join(tmp, "dump.enc"))
    await decryptFile(key, path.join(tmp, "dump.enc"), dump)
    const photos = await remotePhotoList(store, key, filename)
    await fs.mkdir(photosDir, { recursive: true, mode: 0o700 })
    let done = 0
    for (const f of photos) {
      const target = path.join(photosDir, f)
      if (await fs.access(target).then(() => true, () => false)) { done++; continue }
      await store.getFile(`photos/${f}.enc`, path.join(tmp, "p.enc"))
      await decryptFile(key, path.join(tmp, "p.enc"), target)
      if (++done % 50 === 0) onProgress?.(`  photos ${done}/${photos.length}`)
    }
    return { dump, photos: photos.filter((f) => !f.endsWith("_t.jpg")).length }
  } finally {
    await fs.rm(tmp, { recursive: true, force: true })
  }
}
