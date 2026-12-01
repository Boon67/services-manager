/**
 * Local username/password authentication and app-level RBAC.
 *
 * A successful login creates a row in `sessions` and hands the caller an opaque
 * random token. Browsers carry it in the httpOnly `sm_session` cookie; the mobile
 * app sends it as `Authorization: Bearer <token>`. Only a SHA-256 of the token is
 * stored. Every API route calls `requireAppUser()` first, which resolves the token
 * to an active user and their tenant + role (Technician / Dispatcher / Office
 * Manager / Owner).
 */

import { createHash, randomBytes } from "crypto"
import { cookies, headers } from "next/headers"
import { queryPg } from "@/lib/db"

export const SESSION_COOKIE = "sm_session"
/** Sessions slide: each use pushes expiry out to this many days from now. */
export const SESSION_TTL_DAYS = 30

export type Role = "TECHNICIAN" | "DISPATCHER" | "OFFICE_MANAGER" | "OWNER"
export const ROLES: Role[] = ["TECHNICIAN", "DISPATCHER", "OFFICE_MANAGER", "OWNER"]

export interface AppUser {
  userId: string
  tenantId: string
  username: string
  fullName: string
  role: Role
  mustChangePassword: boolean
}

/** Identity or permission failure; routes map this to a 401/403 instead of a 500. */
export class AuthError extends Error {
  constructor(message: string, readonly status: 401 | 403) {
    super(message)
    this.name = "AuthError"
  }
}

/** Returns a 401/403 response for an AuthError, or null for any other error. */
export function authErrorResponse(e: unknown): Response | null {
  return e instanceof AuthError ? Response.json({ error: e.message }, { status: e.status }) : null
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

/** Read the session token from the Bearer header (mobile) or the session cookie (web). */
async function readToken(): Promise<string | null> {
  const auth = (await headers()).get("authorization")
  const m = auth?.match(/^Bearer\s+(.+)$/i)
  if (m) return m[1].trim()
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null
}

/** Create a session for a user and return the raw token (shown to the client once). */
export async function createSession(userId: string, userAgent: string | null): Promise<string> {
  const token = randomBytes(32).toString("base64url")
  await queryPg(
    `INSERT INTO sessions (user_id, token_hash, user_agent, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
    [userId, hashToken(token), userAgent?.slice(0, 300) ?? null, SESSION_TTL_DAYS],
  )
  await queryPg("UPDATE users SET last_login_at = now() WHERE user_id = $1", [userId])
  // Opportunistic cleanup so the table doesn't grow forever.
  await queryPg("DELETE FROM sessions WHERE expires_at < now()")
  return token
}

/** End the caller's current session (logout). */
export async function revokeCurrentSession(): Promise<void> {
  const token = await readToken()
  if (token) await queryPg("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)])
}

/** Sign a user out everywhere, optionally keeping the caller's current session. */
export async function revokeUserSessions(userId: string, keepCurrent = false): Promise<void> {
  const token = keepCurrent ? await readToken() : null
  await queryPg(
    "DELETE FROM sessions WHERE user_id = $1 AND ($2::text IS NULL OR token_hash <> $2)",
    [userId, token ? hashToken(token) : null],
  )
}

/**
 * Resolve the caller to an app user record, or throw a 401 if there is no valid
 * session. Every API route that reads or mutates tenant-scoped data calls this first.
 *
 * Users flagged `must_change_password` (new accounts, admin resets) are rejected with
 * 403 everywhere except the routes that pass `allowPasswordChangePending`.
 */
export async function requireAppUser(opts: { allowPasswordChangePending?: boolean } = {}): Promise<AppUser> {
  const token = await readToken()
  if (!token) throw new AuthError("Not signed in.", 401)

  const rows = await queryPg<{
    user_id: string
    tenant_id: string
    username: string
    full_name: string
    role: Role
    must_change_password: boolean
  }>(
    `UPDATE sessions s
        SET last_seen_at = now(), expires_at = now() + make_interval(days => $2)
       FROM users u
      WHERE s.token_hash = $1 AND s.expires_at > now()
        AND u.user_id = s.user_id AND u.is_active
     RETURNING u.user_id, u.tenant_id, u.username, u.full_name, u.role, u.must_change_password`,
    [hashToken(token), SESSION_TTL_DAYS],
  )
  const row = rows[0]
  if (!row) throw new AuthError("Session expired or invalid. Please sign in again.", 401)

  const user: AppUser = {
    userId: row.user_id,
    tenantId: row.tenant_id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    mustChangePassword: row.must_change_password,
  }
  if (user.mustChangePassword && !opts.allowPasswordChangePending) {
    throw new AuthError("You must change your password before continuing.", 403)
  }
  return user
}

/** Throws if the resolved caller does not hold one of the allowed roles. */
export function assertRole(user: AppUser, allowed: AppUser["role"][]): void {
  if (!allowed.includes(user.role)) {
    throw new AuthError(
      `Role ${user.role} is not permitted to perform this action (requires one of: ${allowed.join(", ")}).`,
      403,
    )
  }
}

/** Cookie options for the session cookie. `Secure` only when served over HTTPS. */
export function sessionCookieOptions(request: Request) {
  const proto = request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "")
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.COOKIE_SECURE === "true" || proto === "https",
    path: "/",
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  }
}
