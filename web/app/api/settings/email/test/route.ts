/** POST /api/settings/email/test — owner only; sends a test message to `{ to }` using the saved settings. */

import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError, HttpError } from "@/lib/errors"
import { logAudit } from "@/lib/audit"
import { getCompany } from "@/lib/tenant"
import { EMAIL_RE, sendEmail, smtpErrorMessage } from "@/lib/email"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const { to } = (await request.json().catch(() => ({}))) as { to?: string }
    if (!to || !EMAIL_RE.test(to.trim())) throw new HttpError(400, "Enter the address to send the test to.")
    const company = await getCompany()
    try {
      await sendEmail({
        to: to.trim(),
        subject: `Test email from ${company?.companyName ?? "Services Manager"}`,
        text: "This is a test message from Services Manager. If you can read it, invoice emails are ready to go.",
      })
    } catch (e) {
      await logAudit(user, { action: "settings.email_test", details: { to: to.trim(), ok: false } })
      return Response.json({ error: smtpErrorMessage(e) }, { status: e instanceof HttpError ? e.status : 502 })
    }
    await logAudit(user, { action: "settings.email_test", details: { to: to.trim(), ok: true } })
    return Response.json({ ok: true })
  } catch (e) {
    return handleRouteError(e, "POST /api/settings/email/test", "Failed to send test email")
  }
}
