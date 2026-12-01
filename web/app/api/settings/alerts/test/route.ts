/** POST /api/settings/alerts/test — send a test alert email, and ping the heartbeat URL if set (owner). */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"
import { smtpErrorMessage } from "@/lib/email"
import { HttpError } from "@/lib/errors"
import { getAlertSettings, sendTestAlert } from "@/lib/alerts"

export const dynamic = "force-dynamic"

export async function POST() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    let to: string
    try {
      to = await sendTestAlert()
    } catch (e) {
      if (e instanceof HttpError) throw e
      throw new HttpError(502, smtpErrorMessage(e))
    }
    const { heartbeatUrl } = await getAlertSettings()
    let heartbeat: string | null = null
    if (heartbeatUrl) {
      try {
        const res = await fetch(heartbeatUrl, { signal: AbortSignal.timeout(10_000) })
        heartbeat = res.ok ? "Heartbeat ping sent." : `Heartbeat URL returned HTTP ${res.status}.`
      } catch (e) {
        heartbeat = `Couldn't reach the heartbeat URL: ${(e as Error).message}`
      }
    }
    return Response.json({ to, heartbeat })
  } catch (e) {
    return handleRouteError(e, "POST /api/settings/alerts/test", "Failed to send test alert")
  }
}
