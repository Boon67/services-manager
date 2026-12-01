/**
 * App-managed database backups.
 *
 * The app's own database role runs `pg_dump -Fc` into SM_BACKUP_DIR (default
 * /var/lib/services-manager/backups, owned by the app user, mode 700). Every
 * dump is verified with `pg_restore --list` before it's kept, and recorded in
 * the `backups` table. Scheduled backups beyond the schedule's keep_count are
 * pruned; manual / pre-update / pre-restore backups are only deleted by hand.
 *
 * Each backup also snapshots the photos folder into `<name>.photos/` beside the
 * dump. Photo files are never modified after upload, so the snapshot is made of
 * hard links and costs almost no disk; deleting a photo later doesn't touch it.
 *
 * Used by the web console (owner: back up now, download, delete, schedule) and
 * by scripts/backup-run.ts, which a systemd timer runs every 15 minutes.
 */

import { spawn } from "child_process"
import { randomBytes } from "crypto"
import { promises as fs, createReadStream, statfs } from "fs"
import path from "path"
import { queryPg, withTransaction } from "@/lib/db"
import { HttpError } from "@/lib/errors"
import { logError, logInfo } from "@/lib/log"
import { getCompany } from "@/lib/tenant"
import { isDue, nextSlot, type BackupFrequency, type BackupScheduleRule } from "@/lib/backup-schedule"
import { photoDir } from "@/lib/photos"

export type BackupKind = "SCHEDULED" | "MANUAL" | "PRE_UPDATE" | "PRE_RESTORE" | "IMPORTED"

export interface BackupRow {
  backup_id: string
  filename: string
  size_bytes: string | null
  kind: BackupKind
  status: "OK" | "FAILED"
  error: string | null
  created_by_name: string | null
  created_at: string
  photo_count: number | null
  offsite_at: string | null
}

export interface BackupSchedule extends BackupScheduleRule {
  keepCount: number
  lastRunAt: string | null
  lastStatus: "OK" | "FAILED" | null
  lastError: string | null
}

const BACKUP_LOCK = 72_002 // advisory-lock key: one backup at a time
const DUMP_TIMEOUT_MS = 15 * 60 * 1000
const FILE_RE = /^services_manager_[A-Za-z0-9_-]+\.dump$/

export function backupDir(): string {
  return process.env.SM_BACKUP_DIR || "/var/lib/services-manager/backups"
}

/** libpq environment for pg_dump/pg_restore — keeps the password out of the process list. */
function pgEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  if (process.env.DATABASE_URL) {
    const u = new URL(process.env.DATABASE_URL)
    env.PGHOST = u.hostname || "localhost"
    env.PGPORT = u.port || "5432"
    env.PGUSER = decodeURIComponent(u.username)
    env.PGPASSWORD = decodeURIComponent(u.password)
    env.PGDATABASE = decodeURIComponent(u.pathname.replace(/^\//, ""))
  } else {
    env.PGHOST = process.env.PG_HOST ?? "localhost"
    env.PGPORT = process.env.PG_PORT ?? "5432"
    env.PGUSER = process.env.PG_USER ?? "services_manager"
    env.PGPASSWORD = process.env.PG_PASSWORD ?? ""
    env.PGDATABASE = process.env.PG_DATABASE ?? "services_manager"
  }
  if (process.env.PG_SSL === "true") env.PGSSLMODE = "require"
  delete env.DATABASE_URL
  return env
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env: pgEnv(), stdio: ["ignore", "ignore", "pipe"] })
    let stderr = ""
    child.stderr.on("data", (d) => { stderr = (stderr + d).slice(-2000) })
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs)
    child.on("error", (e) => { clearTimeout(timer); reject(e) })
    child.on("close", (code, signal) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`${cmd} failed (${signal ?? `exit ${code}`}): ${stderr.trim() || "no output"}`))
    })
  })
}

/** Resolve a catalog filename to a path inside the backup folder, refusing anything else. */
export function backupPath(filename: string): string {
  if (!FILE_RE.test(filename) || path.basename(filename) !== filename) throw new HttpError(400, "Invalid backup name.")
  return path.join(/* turbopackIgnore: true */ backupDir(), filename)
}

/** `<backup>.photos` — the photo snapshot that belongs to a dump. */
export function photoSnapshotPath(filename: string): string {
  return backupPath(filename).replace(/\.dump$/, ".photos")
}

/** Hard-link every photo file into the snapshot folder (copying if links aren't possible). Returns the photo count. */
async function snapshotPhotos(filename: string): Promise<number> {
  const dest = photoSnapshotPath(filename)
  const tmp = `${dest}.partial`
  let files: string[] = []
  try {
    files = (await fs.readdir(/* turbopackIgnore: true */ photoDir())).filter((f) => /^[0-9a-f-]{36}(_t)?\.jpg$/.test(f))
  } catch {
    // No photos folder yet.
  }
  await fs.rm(tmp, { recursive: true, force: true })
  await fs.mkdir(tmp, { mode: 0o700 })
  for (const f of files) {
    const src = path.join(/* turbopackIgnore: true */ photoDir(), f)
    const to = path.join(/* turbopackIgnore: true */ tmp, f)
    try {
      await fs.link(src, to)
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code
      if (code === "ENOENT") continue // deleted while we were copying
      if (code === "EXDEV" || code === "EPERM") await fs.copyFile(src, to)
      else throw e
    }
  }
  await fs.rename(tmp, dest)
  return files.filter((f) => !f.endsWith("_t.jpg")).length
}

function stamp(d = new Date()): string {
  return d.toISOString().replace(/[-:]/g, "").replace("T", "_").slice(0, 15) // 20261201_023000
}

/**
 * Make a backup now. Throws HttpError(409) if another backup is running.
 * A failure is recorded (catalog row + schedule status) and re-thrown.
 */
export async function runBackup(kind: Exclude<BackupKind, "IMPORTED">, userId: string | null = null): Promise<BackupRow> {
  const dir = backupDir()
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
  // Random part so two backups in the same second can never share (and overwrite) a file.
  const filename = `services_manager_${stamp()}_${randomBytes(3).toString("hex")}_${kind.toLowerCase()}.dump`
  const finalPath = path.join(/* turbopackIgnore: true */ dir, filename)
  const tmpPath = `${finalPath}.partial`

  return withTransaction(async (query) => {
    const lock = await query<{ ok: boolean }>("SELECT pg_try_advisory_xact_lock($1) AS ok", [BACKUP_LOCK])
    if (!lock[0].ok) throw new HttpError(409, "A backup is already running. Try again in a minute.")

    try {
      await run("pg_dump", ["--format=custom", "--compress=6", "--no-password", `--file=${tmpPath}`], DUMP_TIMEOUT_MS)
      await run("pg_restore", ["--list", tmpPath], 60_000) // readable dump with a table of contents
      // link() fails if the name exists, unlike rename(); never overwrite another backup.
      await fs.link(tmpPath, finalPath)
      await fs.rm(tmpPath, { force: true })
      await fs.chmod(finalPath, 0o600)
      const { size } = await fs.stat(finalPath)
      const photoCount = await snapshotPhotos(filename)

      const rows = await query<{ backup_id: string }>(
        `INSERT INTO backups (filename, size_bytes, kind, status, created_by, photo_count) VALUES ($1, $2, $3, 'OK', $4, $5) RETURNING backup_id`,
        [filename, size, kind, userId, photoCount],
      )
      if (kind === "SCHEDULED") {
        await query("UPDATE backup_schedule SET last_run_at = now(), last_status = 'OK', last_error = NULL WHERE id")
      }
      logInfo("backup ok", { filename, size, kind })
      return (await listBackupsWith(query, rows[0].backup_id))[0]
    } catch (e) {
      if (e instanceof HttpError) throw e
      await fs.rm(tmpPath, { force: true })
      await fs.rm(finalPath, { force: true })
      await fs.rm(photoSnapshotPath(filename), { recursive: true, force: true })
      await fs.rm(`${photoSnapshotPath(filename)}.partial`, { recursive: true, force: true })
      const message = (e as Error).message.slice(0, 1000)
      logError("backup failed", e, { kind })
      // Record outside this transaction so the failure survives the rollback.
      await queryPg(
        `INSERT INTO backups (filename, kind, status, error, created_by) VALUES ($1, $2, 'FAILED', $3, $4)`,
        [filename, kind, message, userId],
      ).catch(() => {})
      if (kind === "SCHEDULED") {
        await queryPg(
          "UPDATE backup_schedule SET last_run_at = now(), last_status = 'FAILED', last_error = $1 WHERE id",
          [message],
        ).catch(() => {})
      }
      throw new HttpError(500, `Backup failed: ${message.split("\n")[0]}`)
    }
  })
}

type Q = Parameters<Parameters<typeof withTransaction>[0]>[0]

async function listBackupsWith(query: Q, onlyId?: string): Promise<BackupRow[]> {
  return query<BackupRow>(
    `SELECT b.backup_id, b.filename, b.size_bytes, b.kind, b.status, b.error, b.created_at, b.photo_count, b.offsite_at, u.full_name AS created_by_name
       FROM backups b LEFT JOIN users u ON u.user_id = b.created_by
      WHERE ($1::uuid IS NULL OR b.backup_id = $1)
      ORDER BY b.created_at DESC
      LIMIT 500`,
    [onlyId ?? null],
  )
}

export async function listBackups(): Promise<BackupRow[]> {
  return listBackupsWith(queryPg as Q)
}

export async function getBackup(id: string): Promise<BackupRow | null> {
  return (await listBackupsWith(queryPg as Q, id))[0] ?? null
}

/** Delete one backup (file and catalog row). */
export async function deleteBackup(id: string): Promise<BackupRow> {
  const b = await getBackup(id)
  if (!b) throw new HttpError(404, "Backup not found.")
  if (b.status === "OK") await fs.rm(backupPath(b.filename), { force: true })
  await fs.rm(photoSnapshotPath(b.filename), { recursive: true, force: true })
  await queryPg("DELETE FROM backups WHERE backup_id = $1", [id])
  return b
}

/** Keep only the newest `keep` successful scheduled backups. Returns how many were removed. */
export async function pruneScheduled(keep: number): Promise<number> {
  const old = await queryPg<{ backup_id: string }>(
    `SELECT backup_id FROM backups WHERE kind = 'SCHEDULED' AND status = 'OK'
      ORDER BY created_at DESC OFFSET $1`,
    [keep],
  )
  for (const o of old) await deleteBackup(o.backup_id)
  // Failed attempts are only useful for a while.
  await queryPg("DELETE FROM backups WHERE status = 'FAILED' AND created_at < now() - interval '30 days'")
  return old.length
}

/**
 * Reconcile the catalog with the folder: dump files with no row are added as
 * IMPORTED (e.g. copied in by hand) — or PRE_UPDATE / PRE_RESTORE when the deploy
 * scripts made them; rows whose file has vanished are marked FAILED.
 */
export async function syncCatalog(): Promise<void> {
  let files: string[] = []
  try {
    files = (await fs.readdir(/* turbopackIgnore: true */ backupDir())).filter((f) => FILE_RE.test(f))
  } catch {
    return
  }
  const rows = await queryPg<{ backup_id: string; filename: string; status: string }>("SELECT backup_id, filename, status FROM backups")
  const known = new Set(rows.map((r) => r.filename))
  for (const f of files) {
    if (known.has(f)) continue
    const st = await fs.stat(path.join(/* turbopackIgnore: true */ backupDir(), f))
    // Files made by deploy/setup-pi.sh and restore.sh carry their kind in the name.
    const kind = /_pre_update\.dump$/.test(f) ? "PRE_UPDATE" : /_pre_restore\.dump$/.test(f) ? "PRE_RESTORE" : "IMPORTED"
    let photoCount: number | null = null
    try {
      photoCount = (await fs.readdir(/* turbopackIgnore: true */ photoSnapshotPath(f))).filter((x) => /^[0-9a-f-]{36}\.jpg$/.test(x)).length
    } catch {
      // dump without a photo snapshot
    }
    await queryPg(
      `INSERT INTO backups (filename, size_bytes, kind, status, created_at, photo_count) VALUES ($1, $2, $3, 'OK', $4, $5) ON CONFLICT DO NOTHING`,
      [f, st.size, kind, st.mtime, photoCount],
    )
  }
  const present = new Set(files)
  for (const r of rows) {
    if (r.status === "OK" && !present.has(r.filename)) {
      await queryPg("UPDATE backups SET status = 'FAILED', error = 'File is no longer on disk.' WHERE backup_id = $1", [r.backup_id])
    }
  }
}

export async function getSchedule(): Promise<BackupSchedule> {
  const rows = await queryPg<{
    enabled: boolean; frequency: BackupFrequency; time_of_day: string; day_of_week: number; keep_count: number
    last_run_at: string | null; last_status: "OK" | "FAILED" | null; last_error: string | null
  }>("SELECT enabled, frequency, to_char(time_of_day, 'HH24:MI') AS time_of_day, day_of_week, keep_count, last_run_at, last_status, last_error FROM backup_schedule WHERE id")
  const r = rows[0]
  if (!r) throw new Error("backup_schedule row missing — run migrations")
  return {
    enabled: r.enabled, frequency: r.frequency, timeOfDay: r.time_of_day, dayOfWeek: r.day_of_week, keepCount: r.keep_count,
    lastRunAt: r.last_run_at, lastStatus: r.last_status, lastError: r.last_error,
  }
}

export async function updateSchedule(s: Pick<BackupSchedule, "enabled" | "frequency" | "timeOfDay" | "dayOfWeek" | "keepCount">): Promise<BackupSchedule> {
  await queryPg(
    `UPDATE backup_schedule SET enabled = $1, frequency = $2, time_of_day = $3::time, day_of_week = $4, keep_count = $5, updated_at = now() WHERE id`,
    [s.enabled, s.frequency, s.timeOfDay, s.dayOfWeek, s.keepCount],
  )
  return getSchedule()
}

async function timeZone(): Promise<string> {
  return (await getCompany())?.timezone ?? "America/Chicago"
}

export async function nextRunAt(schedule: BackupSchedule): Promise<string | null> {
  const t = nextSlot(schedule, Date.now(), await timeZone())
  return t === null ? null : new Date(t).toISOString()
}

/** Called by the systemd timer: run a scheduled backup if one is due, then prune. */
export async function runScheduledIfDue(): Promise<"ran" | "not-due" | "disabled"> {
  const schedule = await getSchedule()
  if (!schedule.enabled) return "disabled"
  const last = await queryPg<{ at: string | null }>(
    "SELECT max(created_at) AS at FROM backups WHERE kind = 'SCHEDULED' AND status = 'OK'",
  )
  const lastSuccess = last[0]?.at ? Date.parse(last[0].at) : null
  const lastAttempt = schedule.lastRunAt ? Date.parse(schedule.lastRunAt) : null
  if (!isDue(schedule, Date.now(), await timeZone(), lastSuccess, lastAttempt)) return "not-due"
  await runBackup("SCHEDULED")
  await pruneScheduled(schedule.keepCount)
  return "ran"
}

export interface DiskInfo { usedByBackupsBytes: number; freeBytes: number | null; totalBytes: number | null }

export async function diskInfo(): Promise<DiskInfo> {
  const rows = await queryPg<{ total: string | null }>("SELECT sum(size_bytes) AS total FROM backups WHERE status = 'OK'")
  const used = Number(rows[0]?.total ?? 0)
  const fsInfo = await new Promise<{ free: number; total: number } | null>((resolve) =>
    statfs(backupDir(), (err, s) => resolve(err ? null : { free: s.bavail * s.bsize, total: s.blocks * s.bsize })),
  )
  return { usedByBackupsBytes: used, freeBytes: fsInfo?.free ?? null, totalBytes: fsInfo?.total ?? null }
}

/** Open a backup file for download. */
export async function openBackup(id: string): Promise<{ row: BackupRow; size: number; stream: ReturnType<typeof createReadStream> }> {
  const row = await getBackup(id)
  if (!row) throw new HttpError(404, "Backup not found.")
  if (row.status !== "OK") throw new HttpError(409, "This backup failed and has no file to download.")
  const file = backupPath(row.filename)
  let size: number
  try {
    size = (await fs.stat(file)).size
  } catch {
    throw new HttpError(410, "The backup file is no longer on disk.")
  }
  return { row, size, stream: createReadStream(file) }
}

/** Stream a backup's photo snapshot as an uncompressed tar (JPEGs don't compress further). */
export async function openPhotoSnapshot(id: string): Promise<{ row: BackupRow; stream: ReadableStream<Uint8Array> }> {
  const row = await getBackup(id)
  if (!row) throw new HttpError(404, "Backup not found.")
  const dir = photoSnapshotPath(row.filename)
  try {
    await fs.access(dir)
  } catch {
    throw new HttpError(404, "This backup has no photo snapshot.")
  }
  const child = spawn("tar", ["-cf", "-", "-C", dir, "."], { stdio: ["ignore", "pipe", "ignore"] })
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      child.stdout.on("data", (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)))
      child.stdout.on("end", () => controller.close())
      child.on("error", (e) => controller.error(e))
    },
    cancel() {
      child.kill()
    },
  })
  return { row, stream }
}
