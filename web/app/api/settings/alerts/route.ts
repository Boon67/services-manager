/**
 * GET   /api/settings/alerts — alert settings + where alerts go (owner)
 * PATCH /api/settings/alerts — { enabled?, alertEmail?, heartbeatUrl? } (owner)
 */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { alertRecipient, getAlertSettings, updateAlertSettings } from "@/lib/alerts"

export const dynamic = "force-dynamic"

async function view() {
  const s = await getAlertSettings()
  const { sent, ...rest } = s
  return { ...rest, activeAlerts: Object.keys(sent).length, recipient: await alertRecipient(s) }
}

export async function GET() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    return Response.json(await view())
  } catch (e) {
    return handleRouteError(e, "GET /api/settings/alerts", "Failed to load alert settings")
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 500) : v === null ? null : undefined)
    await updateAlertSettings({
      enabled: typeof b.enabled === "boolean" ? b.enabled : undefined,
      alertEmail: "alertEmail" in b ? (str(b.alertEmail) ?? null) : undefined,
      heartbeatUrl: "heartbeatUrl" in b ? (str(b.heartbeatUrl) ?? null) : undefined,
    })
    await logAudit(user, { action: "settings.alerts_update", entityType: "company", entityId: user.tenantId, details: { fields: Object.keys(b) } })
    return Response.json(await view())
  } catch (e) {
    return handleRouteError(e, "PATCH /api/settings/alerts", "Failed to save alert settings")
  }
}
