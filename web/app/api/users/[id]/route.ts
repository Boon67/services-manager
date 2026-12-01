/**
 * PATCH /api/users/:id — owner only. Update { fullName?, email?, role?, isActive? }.
 * Deactivating a user signs them out everywhere. You can't demote or deactivate
 * yourself, and the tenant always keeps at least one active owner.
 */

import { withTransaction } from "@/lib/db"
import { requireAppUser, assertRole, authErrorResponse, ROLES, type Role } from "@/lib/auth"
import { logAudit } from "@/lib/audit"

export const dynamic = "force-dynamic"

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OWNER"])
    const { id } = await params
    const body = await request.json().catch(() => ({}))

    if (body.role !== undefined && !ROLES.includes(body.role)) {
      return Response.json({ error: "Invalid role." }, { status: 400 })
    }
    if (body.fullName !== undefined && !String(body.fullName).trim()) {
      return Response.json({ error: "Full name can't be empty." }, { status: 400 })
    }

    const result = await withTransaction(async (query) => {
      const rows = await query<{ role: Role; is_active: boolean }>(
        "SELECT role, is_active FROM users WHERE user_id = $1 AND tenant_id = $2 FOR UPDATE",
        [id, user.tenantId],
      )
      const target = rows[0]
      if (!target) return { error: "User not found", status: 404 }

      const newRole: Role = body.role ?? target.role
      const newActive: boolean = body.isActive ?? target.is_active

      if (id === user.userId && (newRole !== "OWNER" || !newActive)) {
        return { error: "You can't remove your own owner access or deactivate yourself.", status: 409 }
      }
      if (target.role === "OWNER" && target.is_active && (newRole !== "OWNER" || !newActive)) {
        const owners = await query<{ n: number }>(
          "SELECT count(*)::int AS n FROM users WHERE tenant_id = $1 AND role = 'OWNER' AND is_active",
          [user.tenantId],
        )
        if (owners[0].n <= 1) return { error: "At least one active owner is required.", status: 409 }
      }

      await query(
        `UPDATE users SET
           full_name = COALESCE($3, full_name),
           email = COALESCE($4, email),
           role = $5,
           is_active = $6
         WHERE user_id = $1 AND tenant_id = $2`,
        [id, user.tenantId, body.fullName?.trim() ?? null, body.email?.trim() ?? null, newRole, newActive],
      )

      // Keep the technicians roster in step with the user's role/active flag.
      const isTech = newRole === "TECHNICIAN" && newActive
      const tech = await query("SELECT 1 FROM technicians WHERE user_id = $1", [id])
      if (tech.length) {
        await query("UPDATE technicians SET is_active = $2 WHERE user_id = $1", [id, isTech])
      } else if (isTech) {
        await query("INSERT INTO technicians (tenant_id, user_id) VALUES ($1, $2)", [user.tenantId, id])
      }

      if (!newActive) await query("DELETE FROM sessions WHERE user_id = $1", [id])
      const changes: Record<string, unknown> = {}
      if (newRole !== target.role) changes.role = { from: target.role, to: newRole }
      if (newActive !== target.is_active) changes.isActive = { from: target.is_active, to: newActive }
      if (body.fullName !== undefined) changes.fullName = body.fullName.trim()
      if (body.email !== undefined) changes.email = body.email.trim()
      const action = newActive !== target.is_active ? (newActive ? "user.reactivate" : "user.deactivate") : "user.update"
      await logAudit(user, { action, entityType: "user", entityId: id, details: changes }, query)
      return { ok: true }
    })
    if ("error" in result) return Response.json({ error: result.error }, { status: result.status })
    return Response.json(result)
  } catch (e) {
    const authRes = authErrorResponse(e)
    if (authRes) return authRes
    console.error("PATCH /api/users/[id] error:", e)
    return Response.json({ error: "Failed to update user" }, { status: 500 })
  }
}
