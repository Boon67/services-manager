/**
 * POST /api/auth/login — { username, password } → { token, user }.
 * Sets the httpOnly session cookie for browsers; the mobile app uses the returned
 * token as a Bearer token. Failed attempts are throttled per username + client IP
 * (stored in `login_attempts`, so restarts don't reset the counter). Every attempt
 * is written to the audit log.
 */

import { cookies, headers } from "next/headers"
import { queryPg } from "@/lib/db"
import { verifyPassword } from "@/lib/password"
import { createSession, sessionCookieOptions, SESSION_COOKIE, type Role } from "@/lib/auth"
import { logAudit } from "@/lib/audit"
import { handleRouteError } from "@/lib/errors"

export const dynamic = "force-dynamic"

const MAX_FAILURES = 5
const WINDOW_MINUTES = 15

async function throttled(key: string): Promise<boolean> {
  const rows = await queryPg<{ failures: number }>(
    `SELECT failures FROM login_attempts
      WHERE attempt_key = $1 AND first_failure_at > now() - make_interval(mins => $2)`,
    [key, WINDOW_MINUTES],
  )
  return (rows[0]?.failures ?? 0) >= MAX_FAILURES
}

async function recordFailure(key: string) {
  await queryPg(
    `INSERT INTO login_attempts (attempt_key, failures, first_failure_at) VALUES ($1, 1, now())
     ON CONFLICT (attempt_key) DO UPDATE SET
       failures = CASE WHEN login_attempts.first_failure_at > now() - make_interval(mins => $2)
                       THEN login_attempts.failures + 1 ELSE 1 END,
       first_failure_at = CASE WHEN login_attempts.first_failure_at > now() - make_interval(mins => $2)
                       THEN login_attempts.first_failure_at ELSE now() END`,
    [key, WINDOW_MINUTES],
  )
  await queryPg("DELETE FROM login_attempts WHERE first_failure_at < now() - interval '1 day'")
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}))
    const username = typeof body.username === "string" ? body.username.trim() : ""
    const password = typeof body.password === "string" ? body.password : ""
    if (!username || !password) {
      return Response.json({ error: "Username and password are required." }, { status: 400 })
    }

    const h = await headers()
    const ip = h.get("x-forwarded-for")?.split(",")[0].trim() ?? h.get("x-real-ip") ?? "local"
    const key = `${username.toLowerCase()}|${ip}`
    if (await throttled(key)) {
      await logAudit(null, { action: "auth.login_throttled", entityType: "user", details: { username } })
      return Response.json({ error: "Too many failed attempts. Try again in 15 minutes." }, { status: 429 })
    }

    const rows = await queryPg<{
      user_id: string; tenant_id: string; username: string; full_name: string
      role: Role; password_hash: string | null; is_active: boolean; must_change_password: boolean
    }>(
      `SELECT user_id, tenant_id, username, full_name, role, password_hash, is_active, must_change_password
         FROM users WHERE lower(username) = lower($1)`,
      [username],
    )
    const u = rows[0]
    // Always run a hash comparison so response time doesn't reveal valid usernames.
    const ok = await verifyPassword(password, u?.password_hash ?? "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAA")
    if (!u || !ok || !u.is_active) {
      await recordFailure(key)
      await logAudit(u ? { userId: u.user_id, tenantId: u.tenant_id, fullName: u.full_name } : null, {
        action: "auth.login_failed",
        entityType: "user",
        entityId: u?.user_id ?? null,
        details: { username, reason: !u ? "unknown user" : !u.is_active ? "deactivated" : "bad password" },
      })
      return Response.json({ error: "Invalid username or password." }, { status: 401 })
    }
    await queryPg("DELETE FROM login_attempts WHERE attempt_key = $1", [key])

    const token = await createSession(u.user_id, h.get("user-agent"))
    await logAudit({ userId: u.user_id, tenantId: u.tenant_id, fullName: u.full_name }, {
      action: "auth.login", entityType: "user", entityId: u.user_id,
      details: { client: h.get("authorization") ? "api" : /Dart|okhttp|CFNetwork/i.test(h.get("user-agent") ?? "") ? "mobile" : "web" },
    })
    ;(await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions(request))
    return Response.json({
      token,
      user: {
        userId: u.user_id, tenantId: u.tenant_id, username: u.username,
        fullName: u.full_name, role: u.role, mustChangePassword: u.must_change_password,
      },
    })
  } catch (e) {
    return handleRouteError(e, "POST /api/auth/login", "Login failed.")
  }
}
