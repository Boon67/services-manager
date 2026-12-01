/**
 * First-run setup. Only usable while no company exists; afterwards it 404s.
 *   GET  /api/setup — { needsSetup, companyName } (public: the login page shows the company name)
 *   POST /api/setup — { company: {companyName, ...settings}, owner: {username, fullName, email, password} }
 * Creates the company and the first owner in one transaction (serialized by an
 * advisory lock so two browsers can't both complete setup), then signs the owner in.
 */

import { cookies, headers } from "next/headers"
import { withTransaction } from "@/lib/db"
import { createSession, sessionCookieOptions, SESSION_COOKIE } from "@/lib/auth"
import { handleRouteError, HttpError } from "@/lib/errors"
import { hashPassword, validatePassword } from "@/lib/password"
import { parseCompanyInput } from "@/lib/company-input"
import { getCompany, invalidateCompany, isSetupComplete } from "@/lib/tenant"
import { logAudit } from "@/lib/audit"

export const dynamic = "force-dynamic"

const USERNAME_RE = /^[a-zA-Z0-9._-]{2,40}$/
const SETUP_LOCK = 72_001 // arbitrary advisory-lock key for setup

export async function GET() {
  try {
    const company = await getCompany()
    return Response.json({ needsSetup: !company, companyName: company?.companyName ?? null })
  } catch (e) {
    return handleRouteError(e, "GET /api/setup")
  }
}

export async function POST(request: Request) {
  try {
    if (await isSetupComplete()) return Response.json({ error: "Not found" }, { status: 404 })
    const body = await request.json().catch(() => ({}))
    const company = (body.company ?? {}) as Record<string, unknown>
    const owner = (body.owner ?? {}) as Record<string, unknown>

    const sets = parseCompanyInput(company, true)
    const username = String(owner.username ?? "").trim()
    const fullName = String(owner.fullName ?? "").trim()
    const email = String(owner.email ?? "").trim()
    if (!USERNAME_RE.test(username)) throw new HttpError(400, "Username must be 2–40 letters, digits, dots, dashes or underscores.")
    if (!fullName) throw new HttpError(400, "Your name is required.")
    const invalid = validatePassword(owner.password)
    if (invalid) throw new HttpError(400, invalid)
    const hash = await hashPassword(String(owner.password))

    const result = await withTransaction(async (query) => {
      await query("SELECT pg_advisory_xact_lock($1)", [SETUP_LOCK])
      const existing = await query("SELECT 1 FROM tenants WHERE is_primary")
      if (existing.length) return null

      const cols = sets.map(([c]) => c)
      const tenant = await query<{ tenant_id: string }>(
        `INSERT INTO tenants (is_primary, ${cols.join(", ")}) VALUES (true, ${cols.map((_, i) => `$${i + 1}`).join(", ")})
         RETURNING tenant_id`,
        sets.map(([, v]) => v),
      )
      const tenantId = tenant[0].tenant_id
      const u = await query<{ user_id: string }>(
        `INSERT INTO users (tenant_id, username, email, full_name, role, password_hash, password_changed_at)
         VALUES ($1, $2, $3, $4, 'OWNER', $5, now()) RETURNING user_id`,
        [tenantId, username, email, fullName, hash],
      )
      await logAudit({ userId: u[0].user_id, tenantId, fullName }, { action: "setup.complete", entityType: "company", entityId: tenantId }, query)
      return { tenantId, userId: u[0].user_id }
    })
    if (!result) return Response.json({ error: "Not found" }, { status: 404 })
    invalidateCompany()

    const token = await createSession(result.userId, (await headers()).get("user-agent"))
    ;(await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions(request))
    return Response.json({ ok: true }, { status: 201 })
  } catch (e) {
    return handleRouteError(e, "POST /api/setup", "Setup failed")
  }
}
