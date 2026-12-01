/** GET /api/reports/kpis?range=this_month&compare=last_month */
import { queryPg } from "@/lib/db"
import { computeKpis } from "@/lib/reports"
import { handleRouteError } from "@/lib/errors"
import { requireAppUser, assertRole, authErrorResponse } from "@/lib/auth"
import { getCompany } from "@/lib/tenant"
import { reportRange, todayIn } from "@/lib/dates"

export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["OFFICE_MANAGER", "OWNER"])
    const { searchParams } = new URL(req.url)
    const tz = (await getCompany())?.timezone ?? "America/Chicago"
    const today = todayIn(tz)
    const range = reportRange(searchParams.get("range") ?? "this_month", today)
    const compare = reportRange(searchParams.get("compare") ?? "last_month", today)
    const kpis = await computeKpis(queryPg, user.tenantId, range, compare, tz)
    return Response.json({ ...kpis, range, compare })
  } catch (e) {
    const authResponse = authErrorResponse(e)
    if (authResponse) return authResponse
    return handleRouteError(e, "/api/reports/kpis", "Failed")
  }
}
