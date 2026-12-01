/** GET /api/health — unauthenticated liveness check (verifies the database is reachable). */

import { queryPg } from "@/lib/db"

export const dynamic = "force-dynamic"

export async function GET() {
  try {
    await queryPg("SELECT 1")
    return Response.json({ ok: true })
  } catch {
    return Response.json({ ok: false, error: "database unavailable" }, { status: 503 })
  }
}
