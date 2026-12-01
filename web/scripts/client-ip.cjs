// Preloaded into the production server (node --require ./client-ip.cjs server.js).
//
// Route handlers can't see the TCP peer address, and X-Forwarded-For is set by
// whoever sends the request, so trusting it would let anyone pick the IP that
// login throttling and the audit log see. This hook runs before Next.js on
// every request and stamps the real client address into x-sm-client-ip:
//
//   - The peer is the socket's remote address.
//   - Only if the peer is a trusted proxy (SM_TRUSTED_PROXIES, default
//     loopback, which is where `tailscale serve` connects from) is
//     X-Forwarded-For consulted: walking right to left, skipping trusted hops,
//     the first untrusted address is the client.
//   - Any x-sm-client-ip sent by the client is overwritten.
"use strict"

const http = require("node:http")

const HEADER = "x-sm-client-ip"
const trusted = new Set(
  (process.env.SM_TRUSTED_PROXIES ?? "127.0.0.1,::1")
    .split(",")
    .map((s) => normalize(s.trim()))
    .filter(Boolean),
)

function normalize(ip) {
  if (!ip) return ""
  // IPv4-mapped IPv6 (::ffff:127.0.0.1) → 127.0.0.1
  return ip.startsWith("::ffff:") && ip.includes(".") ? ip.slice(7) : ip
}

function clientIpFor(req) {
  const peer = normalize(req.socket?.remoteAddress)
  if (!trusted.has(peer)) return peer || "unknown"
  const raw = req.headers["x-forwarded-for"]
  const hops = (Array.isArray(raw) ? raw.join(",") : raw ?? "")
    .split(",")
    .map((s) => normalize(s.trim()))
    .filter(Boolean)
  for (let i = hops.length - 1; i >= 0; i--) {
    if (!trusted.has(hops[i])) return hops[i]
  }
  return hops[0] ?? peer
}

const emit = http.Server.prototype.emit
http.Server.prototype.emit = function (event, req, ...rest) {
  if (event === "request" && req && req.headers) {
    req.headers[HEADER] = clientIpFor(req)
  }
  return emit.call(this, event, req, ...rest)
}

module.exports = { clientIpFor }
