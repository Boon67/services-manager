/** GET /api/photos/:id/file[?size=thumb][&download=1] — the image itself. Any signed-in role. */

import { Readable } from "stream"
import { requireAppUser } from "@/lib/auth"
import { handleRouteError, HttpError } from "@/lib/errors"
import { openPhoto } from "@/lib/photos"
import { getPhoto } from "@/lib/photo-access"

export const dynamic = "force-dynamic"

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    const { id } = await params
    const photo = await getPhoto(user.tenantId, id)
    if (!photo) throw new HttpError(404, "Photo not found.")
    const sp = new URL(req.url).searchParams
    const size = sp.get("size") === "thumb" ? "thumb" : "full"
    const { bytes, stream } = await openPhoto(id, size)
    const name = `photo-${new Date(photo.taken_at ?? photo.uploaded_at).toISOString().slice(0, 10)}-${id.slice(0, 8)}.jpg`
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(bytes),
        // Files never change once uploaded.
        "Cache-Control": "private, max-age=31536000, immutable",
        "Content-Disposition": `${sp.get("download") ? "attachment" : "inline"}; filename="${name}"`,
      },
    })
  } catch (e) {
    return handleRouteError(e, "GET /api/photos/[id]/file", "Failed to load photo")
  }
}
