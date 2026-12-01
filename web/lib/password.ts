/**
 * Password hashing with Node's built-in scrypt (no native dependency, so it
 * builds cleanly on the Raspberry Pi). Stored format:
 *   scrypt$<N>$<r>$<p>$<salt b64>$<hash b64>
 */

import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "crypto"

const N = 16384
const R = 8
const P = 1
const KEYLEN = 64

export const MIN_PASSWORD_LENGTH = 10

function scrypt(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))),
  )
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const hash = await scrypt(password, salt, KEYLEN, { N, r: R, p: P })
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${hash.toString("base64")}`
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false
  const parts = stored.split("$")
  if (parts.length !== 6 || parts[0] !== "scrypt") return false
  const [, n, r, p, saltB64, hashB64] = parts
  const expected = Buffer.from(hashB64, "base64")
  const actual = await scrypt(password, Buffer.from(saltB64, "base64"), expected.length, {
    N: Number(n), r: Number(r), p: Number(p),
  })
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

/** Returns an error message, or null if the password is acceptable. */
export function validatePassword(password: unknown): string | null {
  if (typeof password !== "string") return "Password is required."
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
  if (password.length > 200) return "Password is too long."
  return null
}

/** Human-typeable temporary password (no ambiguous characters), e.g. "kq7m-x3vp-9hdt". */
export function generateTempPassword(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
  const bytes = randomBytes(12)
  let out = ""
  for (let i = 0; i < 12; i++) {
    if (i > 0 && i % 4 === 0) out += "-"
    out += alphabet[bytes[i] % alphabet.length]
  }
  return out
}
