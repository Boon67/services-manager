/**
 * Minimal structured logging: one JSON object per line on stdout/stderr, which
 * journald captures (`journalctl -u services-manager -o cat | jq`).
 */

type Level = "info" | "warn" | "error"

function write(level: Level, msg: string, fields: Record<string, unknown> = {}) {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...fields })
  if (level === "error") console.error(line)
  else console.log(line)
}

export const logInfo = (msg: string, fields?: Record<string, unknown>) => write("info", msg, fields)
export const logWarn = (msg: string, fields?: Record<string, unknown>) => write("warn", msg, fields)

export function logError(context: string, e: unknown, fields?: Record<string, unknown>) {
  const err = e as { message?: string; code?: string; stack?: string }
  write("error", context, { error: err?.message ?? String(e), code: err?.code, stack: err?.stack, ...fields })
}
