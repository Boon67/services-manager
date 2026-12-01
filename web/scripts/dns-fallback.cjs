// Dev-only preload: if the local resolver can't find a host (e.g. a just-created
// Snowflake Postgres hostname still negatively cached by the router), retry the
// lookup against public DNS. TLS still verifies against the original hostname.
// Usage: NODE_OPTIONS="--require ./scripts/dns-fallback.cjs" npm run dev
const dns = require("dns")

const originalLookup = dns.lookup
const resolver = new dns.Resolver()
resolver.setServers(["8.8.8.8", "1.1.1.1"])

dns.lookup = function lookup(hostname, options, callback) {
  if (typeof options === "function") {
    callback = options
    options = {}
  }
  const opts = typeof options === "number" ? { family: options } : options || {}
  originalLookup(hostname, opts, (err, address, family) => {
    if (!err || err.code !== "ENOTFOUND") return callback(err, address, family)
    resolver.resolve4(hostname, (rErr, addrs) => {
      if (rErr || !addrs?.length) return callback(err)
      if (opts.all) return callback(null, addrs.map((a) => ({ address: a, family: 4 })))
      callback(null, addrs[0], 4)
    })
  })
}
