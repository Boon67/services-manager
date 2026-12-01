/**
 * Outgoing email (SMTP) settings — owner only.
 *   GET   /api/settings/email — current settings; the password is never returned, only `passwordSet`
 *   PATCH /api/settings/email — partial update. Send `password: ""` to clear it; omit it to keep it.
 */

import { queryPg } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError, HttpError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { str, num, oneOf, bool, assignments } from "@/lib/validate"
import { EMAIL_RE, SMTP_SECURITY, getEmailSettings, toPublic } from "@/lib/email"
import { encryptSecret } from "@/lib/secrets"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    return Response.json(toPublic(await getEmailSettings()))
  } catch (e) {
    return handleRouteError(e, "GET /api/settings/email", "Failed to load email settings")
  }
}

const emailOrNull = (v: unknown, label: string) => {
  const s = str(v, label, { max: 200 })
  if (s && !EMAIL_RE.test(s)) throw new HttpError(400, `${label} looks invalid.`)
  return s
}

export async function PATCH(request: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const has = (k: string) => k in b
    const pairs: [string, unknown][] = [
      ["enabled", has("enabled") ? bool(b.enabled) ?? false : undefined],
      ["host", has("host") ? str(b.host, "SMTP host", { max: 200 }) : undefined],
      ["port", has("port") ? num(b.port, "Port", { required: true, min: 1, max: 65535, int: true }) : undefined],
      ["security", has("security") ? oneOf(b.security, "Security", SMTP_SECURITY, { required: true }) : undefined],
      ["username", has("username") ? str(b.username, "Username", { max: 200 }) : undefined],
      ["password", has("password") ? (typeof b.password === "string" && b.password !== "" ? encryptSecret(b.password.slice(0, 500)) : null) : undefined],
      ["from_address", has("fromAddress") ? emailOrNull(b.fromAddress, "From address") : undefined],
      ["from_name", has("fromName") ? str(b.fromName, "From name", { max: 120 }) : undefined],
      ["reply_to", has("replyTo") ? emailOrNull(b.replyTo, "Reply-to address") : undefined],
    ]
    const { sql, values } = assignments(pairs, 1)
    if (!sql) return Response.json({ error: "Nothing to update." }, { status: 400 })
    await queryPg(`UPDATE email_settings SET ${sql}, updated_at = now() WHERE id`, values)

    const after = await getEmailSettings()
    if (after.enabled && (!after.host || !after.fromAddress)) {
      await queryPg("UPDATE email_settings SET enabled = false WHERE id")
      throw new HttpError(400, "Enter the SMTP host and a from address before turning email on.")
    }
    const changedFields = pairs.filter(([, v]) => v !== undefined).map(([c]) => c)
    await logAudit(user, { action: "settings.email_update", entityType: "company", entityId: user.tenantId, details: { fields: changedFields } })
    return Response.json(toPublic(after))
  } catch (e) {
    return handleRouteError(e, "PATCH /api/settings/email", "Failed to save email settings")
  }
}
