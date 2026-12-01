import { queryPg } from "@/lib/db"
import { requireAppUser, authErrorResponse } from "@/lib/auth"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    const jobId = new URL(req.url).searchParams.get("jobId")
    if (!jobId) return Response.json({ error: "jobId is required" }, { status: 400 })

    const rows = await queryPg(
      `SELECT n.note_id, n.note_text, n.photo_url, n.created_at, u.full_name AS author
       FROM job_notes n
       LEFT JOIN users u ON u.user_id = n.created_by
       WHERE n.job_id = $1 AND n.tenant_id = $2
       ORDER BY n.created_at DESC`,
      [jobId, user.tenantId],
    )
    return Response.json(rows)
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    console.error("GET /api/job-notes error:", e)
    return Response.json({ error: e instanceof Error ? e.message : "Failed to load notes" }, { status: 500 })
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireAppUser()
    const { jobId, noteText, photoUrl } = (await req.json()) as { jobId?: string; noteText?: string; photoUrl?: string }
    if (!jobId || (!noteText?.trim() && !photoUrl)) {
      return Response.json({ error: "jobId and either noteText or photoUrl are required" }, { status: 400 })
    }
    if (photoUrl && (!photoUrl.startsWith("data:image/") || photoUrl.length > 2_000_000)) {
      return Response.json({ error: "photoUrl must be a data URL under 2 MB" }, { status: 400 })
    }
    // Verify the job belongs to this tenant
    const jobRows = await queryPg("SELECT job_id FROM jobs WHERE job_id = $1 AND tenant_id = $2", [jobId, user.tenantId])
    if (!jobRows[0]) return Response.json({ error: "Job not found" }, { status: 404 })

    const rows = await queryPg(
      `INSERT INTO job_notes (tenant_id, job_id, created_by, note_text, photo_url)
       VALUES ($1, $2, $3, $4, $5) RETURNING note_id`,
      [user.tenantId, jobId, user.userId, noteText?.trim() || null, photoUrl || null],
    )
    return Response.json({ noteId: rows[0].note_id }, { status: 201 })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    console.error("POST /api/job-notes error:", e)
    return Response.json({ error: e instanceof Error ? e.message : "Failed to add note" }, { status: 500 })
  }
}
