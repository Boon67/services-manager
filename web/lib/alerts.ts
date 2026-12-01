/**
 * Owner alerts. `runAlertCheck` runs from the 15-minute backup timer:
 *   - emails the owner about each *error* from lib/health.ts, at most once a
 *     day per problem, and once more when it's resolved;
 *   - pings the heartbeat URL, if set (healthchecks.io-style: the URL itself
 *     when healthy, URL + "/fail" when there's an error). If pings stop
 *     arriving, the heartbeat service alerts you even if the Pi is dead.
 * `notifyFailure` is used by the systemd OnFailure hook when a service crashes.
 */

import os from "node:os"
import { queryPg } from "@/lib/db"
import { HttpError } from "@/lib/errors"
import { EMAIL_RE, getEmailSettings, isReady, sendEmail } from "@/lib/email"
import { currentProblems, type Problem } from "@/lib/health"
import { getCompany } from "@/lib/tenant"

export interface AlertSettings {
  enabled: boolean
  alertEmail: string | null
  heartbeatUrl: string | null
  lastCheckAt: string | null
  lastHeartbeatAt: string | null
  lastHeartbeatError: string | null
  sent: Record<string, string>
}

const RESEND_MS = 24 * 3600_000
const RESOLVED: Record<string, string> = {
  "backup.stale": "Backups are running again.",
  "offsite.stale": "Offsite copies are working again.",
  "disk.critical": "Disk space is back above the critical level.",
}
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

export async function getAlertSettings(): Promise<AlertSettings> {
  const r = (await queryPg<Record<string, unknown>>("SELECT * FROM alert_settings WHERE id"))[0] ?? {}
  return {
    enabled: r.enabled !== false,
    alertEmail: (r.alert_email as string) ?? null,
    heartbeatUrl: (r.heartbeat_url as string) ?? null,
    lastCheckAt: iso(r.last_check_at),
    lastHeartbeatAt: iso(r.last_heartbeat_at),
    lastHeartbeatError: (r.last_heartbeat_error as string) ?? null,
    sent: (r.sent as Record<string, string>) ?? {},
  }
}

export function checkHeartbeatUrl(url: string): string {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    throw new HttpError(400, "Heartbeat URL must be a full URL, like https://hc-ping.com/your-uuid")
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new HttpError(400, "Heartbeat URL must start with https://")
  return u.toString()
}

export async function updateAlertSettings(u: { enabled?: boolean; alertEmail?: string | null; heartbeatUrl?: string | null }): Promise<AlertSettings> {
  if (u.alertEmail && !EMAIL_RE.test(u.alertEmail)) throw new HttpError(400, "Alert email address looks invalid.")
  const heartbeat = u.heartbeatUrl ? checkHeartbeatUrl(u.heartbeatUrl) : u.heartbeatUrl
  await queryPg(
    `UPDATE alert_settings SET
       enabled = COALESCE($1, enabled),
       alert_email = CASE WHEN $2::boolean THEN $3 ELSE alert_email END,
       heartbeat_url = CASE WHEN $4::boolean THEN $5 ELSE heartbeat_url END,
       updated_at = now() WHERE id`,
    [u.enabled ?? null, u.alertEmail !== undefined, u.alertEmail || null, u.heartbeatUrl !== undefined, heartbeat || null],
  )
  return getAlertSettings()
}

/** Where alerts go: the configured address, else the owner's email, else the company email. */
export async function alertRecipient(s?: AlertSettings): Promise<string | null> {
  const settings = s ?? (await getAlertSettings())
  if (settings.alertEmail) return settings.alertEmail
  const owner = await queryPg<{ email: string | null }>(
    "SELECT email FROM users WHERE role = 'OWNER' AND is_active AND email IS NOT NULL ORDER BY created_at LIMIT 1",
  )
  return owner[0]?.email ?? (await getCompany())?.email ?? null
}

async function sendAlert(subject: string, body: string, to: string) {
  const company = (await getCompany())?.companyName ?? "Services Manager"
  await sendEmail({
    to,
    subject: `[${company}] ${subject}`,
    text: `${body}\n\n— Services Manager on ${os.hostname()}\nTo change where alerts go: Settings → Alerts.`,
  })
}

async function ping(url: string, fail: boolean): Promise<string | null> {
  const target = fail ? `${url.replace(/\/+$/, "")}/fail` : url
  try {
    const res = await fetch(target, { method: "GET", signal: AbortSignal.timeout(10_000) })
    return res.ok ? null : `Heartbeat URL returned HTTP ${res.status}`
  } catch (e) {
    return `Couldn't reach the heartbeat URL: ${(e as Error).message}`
  }
}

export interface AlertCheckResult { problems: Problem[]; emailed: string[]; resolved: string[]; heartbeat: "sent" | "failed" | "off"; note: string | null }

export async function runAlertCheck(now = Date.now()): Promise<AlertCheckResult> {
  const s = await getAlertSettings()
  const problems = await currentProblems()
  const errors = problems.filter((p) => p.level === "error")
  const sent = { ...s.sent }
  const emailed: string[] = []
  const resolved: string[] = []
  let note: string | null = null

  if (s.enabled) {
    const email = await getEmailSettings()
    const to = await alertRecipient(s)
    if (!isReady(email) || !to) {
      note = !isReady(email) ? "Email isn't set up, so alerts can't be sent." : "No alert email address (set one in Settings → Alerts)."
    } else {
      for (const p of errors) {
        const last = sent[p.key] ? Date.parse(sent[p.key]) : 0
        if (now - last < RESEND_MS) continue
        try {
          await sendAlert(p.title, `${p.title}.\n\n${p.detail}\n\nOpen the app → ${p.href.replace("/", "") || "home"} to fix it.`, to)
          sent[p.key] = new Date(now).toISOString()
          emailed.push(p.key)
        } catch (e) {
          note = `Couldn't send an alert email: ${(e as Error).message}`
        }
      }
      const active = new Set(errors.map((p) => p.key))
      for (const key of Object.keys(sent)) {
        if (active.has(key) || key.startsWith("unit:")) continue
        try {
          await sendAlert("Resolved", RESOLVED[key] ?? "An earlier problem has cleared.", to)
        } catch {
          // Not worth retrying; the problem is gone either way.
        }
        delete sent[key]
        resolved.push(key)
      }
    }
  }

  let heartbeat: AlertCheckResult["heartbeat"] = "off"
  let heartbeatError: string | null = null
  if (s.heartbeatUrl) {
    heartbeatError = await ping(s.heartbeatUrl, errors.length > 0)
    heartbeat = heartbeatError ? "failed" : "sent"
  }
  await queryPg(
    `UPDATE alert_settings SET sent = $1, last_check_at = now(),
       last_heartbeat_at = CASE WHEN $2 THEN now() ELSE last_heartbeat_at END, last_heartbeat_error = $3 WHERE id`,
    [JSON.stringify(sent), heartbeat === "sent", heartbeatError],
  )
  return { problems, emailed, resolved, heartbeat, note }
}

export async function sendTestAlert(): Promise<string> {
  const to = await alertRecipient()
  if (!to) throw new HttpError(409, "Set an alert email address first.")
  await sendAlert("Test alert", "This is a test. If you can read it, Services Manager can reach you when something needs attention.", to)
  return to
}

/** A systemd unit failed (OnFailure hook). Rate-limited per unit like other alerts. */
export async function notifyFailure(unit: string, now = Date.now()): Promise<boolean> {
  const s = await getAlertSettings()
  const key = `unit:${unit}`
  if (!s.enabled || (s.sent[key] && now - Date.parse(s.sent[key]) < 3600_000)) return false
  const to = await alertRecipient(s)
  if (!to || !isReady(await getEmailSettings())) return false
  const what = unit.startsWith("services-manager-backup") ? "The scheduled backup job failed" : `${unit} stopped unexpectedly`
  await sendAlert(what, `${what} on ${os.hostname()} at ${new Date(now).toLocaleString()}.\n\nIf the app is down, it restarts automatically; if this repeats, check \`journalctl -u ${unit}\` on the Pi.`, to)
  await queryPg("UPDATE alert_settings SET sent = sent || jsonb_build_object($1::text, $2::text) WHERE id", [key, new Date(now).toISOString()])
  return true
}
