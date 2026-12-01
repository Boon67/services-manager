/**
 * Encryption at rest for stored credentials (SMTP password, offsite storage
 * keys). AES-256-GCM with a key that never goes into the database, so a
 * database dump or offsite backup alone doesn't reveal them.
 *
 * Key source, in order:
 *   1. SM_SECRET_KEY — 32 bytes, base64 (setup-pi.sh generates one into .env.local)
 *   2. SM_SECRET_FILE (default /var/lib/services-manager/secret.key), created
 *      on first use with mode 0600 if it doesn't exist.
 *
 * Losing the key only loses the stored credentials (re-enter them in
 * Settings); business data is unaffected. Values written before encryption
 * existed are plain text and still read correctly; they are re-encrypted the
 * next time they are saved.
 */

import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

const PREFIX = "enc:v1:"
let cachedKey: Buffer | null = null

function loadKey(): Buffer {
  if (cachedKey) return cachedKey
  const fromEnv = process.env.SM_SECRET_KEY?.trim()
  if (fromEnv) {
    const key = Buffer.from(fromEnv, "base64")
    if (key.length !== 32) throw new Error("SM_SECRET_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32).")
    return (cachedKey = key)
  }
  const file = process.env.SM_SECRET_FILE || "/var/lib/services-manager/secret.key"
  try {
    cachedKey = Buffer.from(fs.readFileSync(/* turbopackIgnore: true */ file, "utf8").trim(), "base64")
  } catch {
    const key = crypto.randomBytes(32)
    fs.mkdirSync(/* turbopackIgnore: true */ path.dirname(file), { recursive: true, mode: 0o700 })
    // wx: never overwrite a key another process just wrote.
    try {
      fs.writeFileSync(/* turbopackIgnore: true */ file, key.toString("base64") + "\n", { mode: 0o600, flag: "wx" })
      cachedKey = key
    } catch {
      cachedKey = Buffer.from(fs.readFileSync(/* turbopackIgnore: true */ file, "utf8").trim(), "base64")
    }
  }
  if (cachedKey.length !== 32) throw new Error(`Secret key file ${file} is invalid.`)
  return cachedKey
}

export function encryptSecret(plain: string | null): string | null {
  if (plain === null || plain === "") return plain
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv("aes-256-gcm", loadKey(), iv)
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()])
  return PREFIX + [iv, cipher.getAuthTag(), ct].map((b) => b.toString("base64")).join(":")
}

/** Decrypt a stored value. Returns null if it can't be decrypted (key changed). */
export function decryptSecret(stored: string | null): string | null {
  if (!stored || !stored.startsWith(PREFIX)) return stored
  try {
    const [iv, tag, ct] = stored.slice(PREFIX.length).split(":").map((s) => Buffer.from(s, "base64"))
    const decipher = crypto.createDecipheriv("aes-256-gcm", loadKey(), iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8")
  } catch {
    return null
  }
}

export const isEncrypted = (stored: string | null) => !!stored && stored.startsWith(PREFIX)
