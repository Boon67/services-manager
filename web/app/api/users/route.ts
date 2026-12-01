/**
 * User management — owner only.
 *   GET  /api/users  — all users in the tenant, with session counts
 *   POST /api/users  — create { username, fullName, email, role, password? }
 *                      With no password a temporary one is generated and returned
 *                      once; the user must change it at first sign-in.
 * Technician users also get a `technicians` row so they can be assigned jobs.
 */

import { queryPg, withTransaction } from "@/lib/db"
import { requireAppUser, assertRole, authErrorResponse, ROLES, type Role } from "@/lib/auth"
import { hashPassword, validatePassword, generateTempPassword } from "@/lib/password"
import { logAudit } from "@/lib/audit"

export const dynamic = "force-dynamic"

const USERNAME_RE = /^[a-zA-Z0-9._-]{2,40}$/

export async function GET() {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const rows = await queryPg(
      `SELECT u.user_id, u.username, u.full_name, u.email, u.role, u.is_active,
              u.must_change_password, u.last_login_at, u.password_changed_at, u.created_at,
              (SELECT count(*)::int FROM sessions s WHERE s.user_id = u.user_id AND s.expires_at > now()) AS active_sessions
         FROM users u
        WHERE u.tenant_id = $1
        ORDER BY u.is_active DESC, u.role, u.full_name`,
      [user.tenantId],
    )
    return Response.json(rows)
  } catch (e) {
    const authRes = authErrorResponse(e)
    if (authRes) return authRes
    console.error("GET /api/users error:", e)
    return Response.json({ error: "Failed to load users" }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const body = await request.json().catch(() => ({}))

    const username = String(body.username ?? "").trim()
    const fullName = String(body.fullName ?? "").trim()
    const email = String(body.email ?? "").trim()
    const role = body.role as Role
    if (!USERNAME_RE.test(username)) {
      return Response.json({ error: "Username must be 2–40 letters, digits, dots, dashes or underscores." }, { status: 400 })
    }
    if (!fullName) return Response.json({ error: "Full name is required." }, { status: 400 })
    if (!ROLES.includes(role)) return Response.json({ error: "Invalid role." }, { status: 400 })

    const generated = !body.password
    const password: string = generated ? generateTempPassword() : body.password
    const invalid = validatePassword(password)
    if (invalid) return Response.json({ error: invalid }, { status: 400 })
    const hash = await hashPassword(password)

    const result = await withTransaction(async (query) => {
      const dup = await query("SELECT 1 FROM users WHERE lower(username) = lower($1)", [username])
      if (dup.length) return { error: `Username "${username}" is already taken.`, status: 409 }
      const rows = await query<{ user_id: string }>(
        `INSERT INTO users (tenant_id, username, email, full_name, role, password_hash, must_change_password, password_changed_at)
         VALUES ($1, $2, $3, $4, $5, $6, true, now()) RETURNING user_id`,
        [user.tenantId, username, email, fullName, role, hash],
      )
      const userId = rows[0].user_id
      if (role === "TECHNICIAN") {
        await query("INSERT INTO technicians (tenant_id, user_id) VALUES ($1, $2)", [user.tenantId, userId])
      }
      await logAudit(user, { action: "user.create", entityType: "user", entityId: userId, details: { username, role } }, query)
      return { userId }
    })
    if ("error" in result) return Response.json({ error: result.error }, { status: result.status })
    return Response.json({ ...result, temporaryPassword: generated ? password : undefined }, { status: 201 })
  } catch (e) {
    const authRes = authErrorResponse(e)
    if (authRes) return authRes
    console.error("POST /api/users error:", e)
    return Response.json({ error: "Failed to create user" }, { status: 500 })
  }
}
