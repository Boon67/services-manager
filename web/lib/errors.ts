/**
 * Shared error handling for API routes. Auth errors map to 401/403, known
 * Postgres conflicts to 409/400, and everything else is logged in full and
 * returned as a generic 500 — internal messages never reach the client.
 */

import { authErrorResponse } from "@/lib/auth"
import { logError } from "@/lib/log"

/** Error with a user-safe message and status, for validation failures deep in helpers. */
export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
    this.name = "HttpError"
  }
}

export function handleRouteError(e: unknown, context: string, fallback = "Something went wrong. Please try again."): Response {
  const authRes = authErrorResponse(e)
  if (authRes) return authRes
  if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status })

  const code = (e as { code?: string })?.code
  if (code === "23P01") {
    return Response.json({ error: "That technician already has an appointment overlapping this time slot." }, { status: 409 })
  }
  if (code === "23505") return Response.json({ error: "That record already exists." }, { status: 409 })
  if (code === "23503") return Response.json({ error: "A related record was not found." }, { status: 400 })
  if (code === "22P02") return Response.json({ error: "Invalid identifier or value." }, { status: 400 })
  if (code === "40P01" || code === "40001") {
    return Response.json({ error: "The system was busy. Please try again." }, { status: 503 })
  }

  logError(context, e)
  return Response.json({ error: fallback }, { status: 500 })
}
