/**
 * Resolves the calling identity (browser SSO session or Programmatic-Access-Token
 * authenticated mobile client) to an app-level user record in Postgres.
 *
 * Snowflake App Runtime apps get the caller's identity via caller's-rights queries
 * against Snowflake (`querySnowflake(sql, { callersRights: true })` resolves
 * `CURRENT_USER()` to whichever Snowflake identity opened the app or authenticated
 * with a PAT). Our own RBAC (Technician / Dispatcher / Office Manager / Owner) and
 * tenant scoping live in Postgres, not in Snowflake table grants, since the
 * business data itself lives in Postgres. So this module bridges the two: ask
 * Snowflake who the caller is, then look that identity up in our own `users` table.
 *
 * Local dev note: caller's rights has no effect outside SPCS, so `CURRENT_USER()`
 * resolves to whatever local `snow` CLI connection is active. Seed a matching row
 * in `users.snowflake_username` for your local user to exercise a specific role
 * during development (see README).
 */

import { querySnowflake } from "@/lib/snowflake"
import { queryPg } from "@/lib/db"

export interface AppUser {
  userId: string
  tenantId: string
  fullName: string
  role: "TECHNICIAN" | "DISPATCHER" | "OFFICE_MANAGER" | "OWNER"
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

/** Ask Snowflake who the caller is. Falls back to owner's-rights identity outside SPCS. */
async function resolveSnowflakeUsername(): Promise<string> {
  const rows = await querySnowflake("SELECT CURRENT_USER() AS USERNAME", { callersRights: true })
  const username = rows[0]?.USERNAME
  if (!username) {
    throw new AuthError("Could not resolve the calling Snowflake identity.", 401)
  }
  return String(username)
}

/**
 * Resolve the caller to an app user record, or throw a 401-equivalent error if the
 * calling identity has no matching row. Every API route that mutates or reads
 * tenant-scoped data should call this first.
 */
export async function requireAppUser(): Promise<AppUser> {
  const username = await resolveSnowflakeUsername()
  const rows = await queryPg<{
    user_id: string
    tenant_id: string
    full_name: string
    role: AppUser["role"]
  }>(
    "SELECT user_id, tenant_id, full_name, role FROM users WHERE upper(snowflake_username) = upper($1) AND is_active",
    [username],
  )
  const row = rows[0]
  if (!row) {
    throw new AuthError(
      `No app user is linked to Snowflake identity "${username}". Seed a row in users.snowflake_username for this identity.`,
      401,
    )
  }
  return { userId: row.user_id, tenantId: row.tenant_id, fullName: row.full_name, role: row.role }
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
