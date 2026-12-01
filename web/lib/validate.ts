/** Small input helpers for API routes. Each throws HttpError(400) with a user-facing message. */

import { HttpError } from "@/lib/errors"

export function str(v: unknown, label: string, opts: { required?: boolean; max?: number } = {}): string | null {
  if (v === undefined || v === null || String(v).trim() === "") {
    if (opts.required) throw new HttpError(400, `${label} is required.`)
    return null
  }
  const s = String(v).trim()
  if (s.length > (opts.max ?? 200)) throw new HttpError(400, `${label} is too long (max ${opts.max ?? 200}).`)
  return s
}

export function num(v: unknown, label: string, opts: { required?: boolean; min?: number; max?: number; int?: boolean } = {}): number | null {
  if (v === undefined || v === null || v === "") {
    if (opts.required) throw new HttpError(400, `${label} is required.`)
    return null
  }
  const n = Number(v)
  if (!Number.isFinite(n) || (opts.int && !Number.isInteger(n))) throw new HttpError(400, `${label} must be a ${opts.int ? "whole " : ""}number.`)
  if (opts.min !== undefined && n < opts.min) throw new HttpError(400, `${label} must be at least ${opts.min}.`)
  if (opts.max !== undefined && n > opts.max) throw new HttpError(400, `${label} must be at most ${opts.max}.`)
  return n
}

export function oneOf<T extends string>(v: unknown, label: string, allowed: readonly T[], opts: { required?: boolean } = {}): T | null {
  if (v === undefined || v === null || v === "") {
    if (opts.required) throw new HttpError(400, `${label} is required.`)
    return null
  }
  if (!allowed.includes(v as T)) throw new HttpError(400, `${label} must be one of ${allowed.join(", ")}.`)
  return v as T
}

export function isoDate(v: unknown, label: string): string | null {
  if (v === undefined || v === null || v === "") return null
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) {
    throw new HttpError(400, `${label} must be a date (YYYY-MM-DD).`)
  }
  return v
}

export function bool(v: unknown): boolean | null {
  if (v === undefined || v === null) return null
  return v === true || v === "true"
}

/** Build "col = $n" assignments from [column, value] pairs, skipping undefined values. */
export function assignments(pairs: [string, unknown][], startAt: number): { sql: string; values: unknown[] } {
  const used = pairs.filter(([, v]) => v !== undefined)
  return { sql: used.map(([c], i) => `${c} = $${i + startAt}`).join(", "), values: used.map(([, v]) => v) }
}
