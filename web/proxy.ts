/**
 * Request gate (Next.js 16 proxy, formerly middleware), in order:
 *  1. First run: until the company exists, every page goes to /setup and other
 *     API calls get 503. After setup, /setup is gone.
 *  2. Cross-site write protection: state-changing browser requests (cookie auth)
 *     must come from this app's own origin. Bearer-token clients (mobile) are
 *     exempt — they can't be driven by a malicious web page.
 *  3. Sign-in: pages without a session cookie go to /login; API calls with
 *     neither a cookie nor a Bearer token get 401. This is only a presence
 *     check — routes validate the token via requireAppUser().
 */

import { NextResponse, type NextRequest } from "next/server"
import { isSetupComplete } from "@/lib/tenant"

const PUBLIC_PATHS = ["/login", "/api/auth/login", "/api/health"]
const SETUP_PATHS = ["/setup", "/api/setup"]
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"])
/** Largest accepted request body. Photo uploads (one per request) get more room; the route caps the file at 25 MB. */
const MAX_BODY_BYTES = 3 * 1024 * 1024
const MAX_PHOTO_BODY_BYTES = 26 * 1024 * 1024

function sameOrigin(request: NextRequest): boolean {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  const origin = request.headers.get("origin")
  if (origin) {
    try {
      return new URL(origin).host === host
    } catch {
      return false
    }
  }
  // No Origin header (some older browsers on same-origin requests): fall back to Fetch Metadata.
  const site = request.headers.get("sec-fetch-site")
  return site === null || site === "same-origin" || site === "none"
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  const isApi = pathname.startsWith("/api/")
  const hasBearer = /^Bearer\s+\S+/i.test(request.headers.get("authorization") ?? "")

  const bodyLimit = pathname === "/api/photos" && request.method === "POST" ? MAX_PHOTO_BODY_BYTES : MAX_BODY_BYTES
  if (Number(request.headers.get("content-length") ?? 0) > bodyLimit) {
    return NextResponse.json({ error: "Request too large." }, { status: 413 })
  }

  if (!SAFE_METHODS.has(request.method) && !hasBearer && !sameOrigin(request)) {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 })
  }

  if (pathname !== "/api/health") {
    let setupDone = true
    try {
      setupDone = await isSetupComplete()
    } catch {
      // Database down: let the route report it rather than redirect-looping to /setup.
    }
    if (!setupDone) {
      if (SETUP_PATHS.includes(pathname)) return NextResponse.next()
      if (isApi) return NextResponse.json({ error: "Setup has not been completed." }, { status: 503 })
      const url = request.nextUrl.clone()
      url.pathname = "/setup"
      url.search = ""
      return NextResponse.redirect(url)
    }
    if (pathname === "/setup") {
      const url = request.nextUrl.clone()
      url.pathname = "/login"
      url.search = ""
      return NextResponse.redirect(url)
    }
  }

  if (PUBLIC_PATHS.includes(pathname) || pathname === "/api/setup") return NextResponse.next()

  const hasSession = request.cookies.has("sm_session") || hasBearer
  if (hasSession) return NextResponse.next()

  if (isApi) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 })
  }
  const url = request.nextUrl.clone()
  url.pathname = "/login"
  url.search = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname + search)}`
  return NextResponse.redirect(url)
}

export const config = {
  // Skip static assets.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:png|jpg|svg|ico|webp)$).*)"],
}
