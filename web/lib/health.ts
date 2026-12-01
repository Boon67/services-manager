/**
 * System health: is everything that protects the business actually working?
 * Shown as a banner to the office (components/health-banner.tsx) and emailed
 * to the owner by the alert check (lib/alerts.ts).
 *
 * `evaluateHealth` is pure (facts in, problems out) so it can be unit-tested;
 * `gatherFacts` reads them from the database and disk.
 */

import { statfs } from "node:fs"
import { queryPg } from "@/lib/db"
import { backupDir, getSchedule } from "@/lib/backup"
import type { BackupFrequency } from "@/lib/backup-schedule"
import { getEmailSettings, isReady } from "@/lib/email"
import { getOffsiteSettings, missingConfig } from "@/lib/offsite"

export type Level = "error" | "warning"
export interface Problem { key: string; level: Level; title: string; detail: string; href: string }

export interface HealthFacts {
  now: number
  schedule: { enabled: boolean; frequency: BackupFrequency; lastStatus: "OK" | "FAILED" | null; lastError: string | null }
  lastOkBackupAt: number | null
  offsite: {
    enabled: boolean; configured: boolean; frequency: "EVERY_BACKUP" | "DAILY" | "WEEKLY"
    lastStatus: "OK" | "FAILED" | null; lastError: string | null; lastSuccessAt: number | null
  }
  emailReady: boolean
  disk: { freeBytes: number; totalBytes: number } | null
}

const HOUR = 3600_000
const PERIOD_HOURS: Record<BackupFrequency, number> = { EVERY_6_HOURS: 6, EVERY_12_HOURS: 12, DAILY: 24, WEEKLY: 168 }

function age(now: number, t: number | null): string {
  if (t === null) return "never"
  const h = (now - t) / HOUR
  return h < 48 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`
}

export function evaluateHealth(f: HealthFacts): Problem[] {
  const out: Problem[] = []

  // Local backups.
  if (!f.schedule.enabled) {
    out.push({ key: "backup.disabled", level: "warning", title: "Automatic backups are off", detail: "Turn them back on in Backups → Schedule.", href: "/backups" })
  } else {
    const allowed = (PERIOD_HOURS[f.schedule.frequency] * 1.5 + 2) * HOUR
    if (f.lastOkBackupAt === null || f.now - f.lastOkBackupAt > allowed) {
      out.push({
        key: "backup.stale", level: "error", title: "Backups have stopped",
        detail: `The last good backup was ${age(f.now, f.lastOkBackupAt)}.${f.schedule.lastStatus === "FAILED" && f.schedule.lastError ? ` Last error: ${f.schedule.lastError}` : ""}`,
        href: "/backups",
      })
    } else if (f.schedule.lastStatus === "FAILED") {
      out.push({ key: "backup.failed", level: "warning", title: "The last automatic backup failed", detail: f.schedule.lastError ?? "See the Backups page.", href: "/backups" })
    }
  }

  // Offsite copy.
  if (!f.offsite.enabled || !f.offsite.configured) {
    out.push({
      key: "offsite.off", level: "warning", title: "No offsite copy",
      detail: "All backups are on this Pi. If it's lost or damaged, so are they. Set up an offsite copy on the Backups page.",
      href: "/backups",
    })
  } else {
    const days = f.offsite.frequency === "WEEKLY" ? 8 : 2
    if (f.offsite.lastSuccessAt === null || f.now - f.offsite.lastSuccessAt > days * 24 * HOUR) {
      out.push({
        key: "offsite.stale", level: "error", title: "Offsite copies have stopped",
        detail: `The last successful offsite copy was ${age(f.now, f.offsite.lastSuccessAt)}.${f.offsite.lastStatus === "FAILED" && f.offsite.lastError ? ` Last error: ${f.offsite.lastError}` : ""}`,
        href: "/backups",
      })
    } else if (f.offsite.lastStatus === "FAILED") {
      out.push({ key: "offsite.failed", level: "warning", title: "The last offsite copy failed", detail: f.offsite.lastError ?? "See the Backups page.", href: "/backups" })
    }
  }

  // Email (needed for invoices and for these alerts).
  if (!f.emailReady) {
    out.push({ key: "email.off", level: "warning", title: "Email isn't set up", detail: "Invoices can't be emailed and alerts can't reach you. Set it up in Settings → Email.", href: "/settings" })
  }

  // Disk.
  if (f.disk) {
    const pct = f.disk.freeBytes / f.disk.totalBytes
    const gb = (f.disk.freeBytes / 1e9).toFixed(1)
    if (pct < 0.02 || f.disk.freeBytes < 1e9) {
      out.push({ key: "disk.critical", level: "error", title: "The disk is almost full", detail: `${gb} GB free. Backups and photo uploads will start failing. Delete old backups or add storage.`, href: "/backups" })
    } else if (pct < 0.1 || f.disk.freeBytes < 5e9) {
      out.push({ key: "disk.low", level: "warning", title: "Disk space is getting low", detail: `${gb} GB free.`, href: "/backups" })
    }
  }

  return out
}

export async function gatherFacts(): Promise<HealthFacts> {
  const [schedule, last, offsite, email, disk] = await Promise.all([
    getSchedule(),
    queryPg<{ at: string | null }>("SELECT max(created_at) AS at FROM backups WHERE status = 'OK'"),
    getOffsiteSettings(),
    getEmailSettings(),
    new Promise<{ freeBytes: number; totalBytes: number } | null>((resolve) =>
      statfs(backupDir(), (err, s) => resolve(err ? null : { freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize })),
    ),
  ])
  const ms = (v: string | null) => (v ? Date.parse(v) : null)
  return {
    now: Date.now(),
    schedule: { enabled: schedule.enabled, frequency: schedule.frequency, lastStatus: schedule.lastStatus, lastError: schedule.lastError },
    lastOkBackupAt: ms(last[0]?.at ? new Date(last[0].at).toISOString() : null),
    offsite: {
      enabled: offsite.enabled, configured: missingConfig(offsite) === null, frequency: offsite.frequency,
      lastStatus: offsite.lastStatus, lastError: offsite.lastError, lastSuccessAt: ms(offsite.lastSuccessAt),
    },
    emailReady: isReady(email),
    disk,
  }
}

export async function currentProblems(): Promise<Problem[]> {
  return evaluateHealth(await gatherFacts())
}
