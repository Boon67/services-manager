/**
 * Offsite backup encryption. Everything sent offsite is encrypted with a key
 * derived from the owner's passphrase, so the storage provider (or whoever
 * finds the USB drive) can't read it, and it can be decrypted on a brand-new
 * Pi with nothing but the passphrase.
 *
 * Key: scrypt(passphrase, salt). The salt and KDF parameters live in
 * `services-manager.json` at the destination, along with a check value so a
 * wrong passphrase is caught before anything is uploaded or restored.
 *
 * File format: "SMENC1" | 12-byte IV | AES-256-GCM ciphertext | 16-byte tag.
 * Files are processed as streams, so large dumps don't need to fit in memory.
 */

import crypto from "node:crypto"
import { createReadStream, createWriteStream } from "node:fs"
import fs from "node:fs/promises"
import { pipeline } from "node:stream/promises"

const MAGIC = Buffer.from("SMENC1")
const IV_LEN = 12
const TAG_LEN = 16
const CHECK_TEXT = "services-manager offsite v1"

export interface DestinationManifest {
  format: 1
  app: "services-manager"
  created_at: string
  kdf: { name: "scrypt"; N: number; r: number; p: number; salt: string }
  check: string // base64 of an encrypted CHECK_TEXT
}

const KDF = { N: 2 ** 15, r: 8, p: 1 }

function deriveKey(passphrase: string, kdf: DestinationManifest["kdf"]): Buffer {
  return crypto.scryptSync(passphrase.normalize("NFKC"), Buffer.from(kdf.salt, "base64"), 32, {
    N: kdf.N, r: kdf.r, p: kdf.p, maxmem: 128 * kdf.N * kdf.r * 2,
  })
}

function sealBuffer(key: Buffer, plain: Buffer): Buffer {
  const iv = crypto.randomBytes(IV_LEN)
  const c = crypto.createCipheriv("aes-256-gcm", key, iv)
  const ct = Buffer.concat([c.update(plain), c.final()])
  return Buffer.concat([MAGIC, iv, ct, c.getAuthTag()])
}

function openBuffer(key: Buffer, sealed: Buffer): Buffer {
  if (sealed.length < MAGIC.length + IV_LEN + TAG_LEN || !sealed.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error("Not an encrypted Services Manager file.")
  }
  const iv = sealed.subarray(MAGIC.length, MAGIC.length + IV_LEN)
  const tag = sealed.subarray(sealed.length - TAG_LEN)
  const d = crypto.createDecipheriv("aes-256-gcm", key, iv)
  d.setAuthTag(tag)
  return Buffer.concat([d.update(sealed.subarray(MAGIC.length + IV_LEN, sealed.length - TAG_LEN)), d.final()])
}

/** A new destination manifest and its key. */
export function newManifest(passphrase: string): { manifest: DestinationManifest; key: Buffer } {
  const kdf = { name: "scrypt" as const, ...KDF, salt: crypto.randomBytes(16).toString("base64") }
  const key = deriveKey(passphrase, kdf)
  return {
    key,
    manifest: {
      format: 1, app: "services-manager", created_at: new Date().toISOString(), kdf,
      check: sealBuffer(key, Buffer.from(CHECK_TEXT)).toString("base64"),
    },
  }
}

/** The key for an existing destination, or an error if the passphrase is wrong. */
export function unlockManifest(manifest: DestinationManifest, passphrase: string): Buffer {
  if (manifest?.app !== "services-manager" || manifest.format !== 1) throw new Error("The destination has an unrecognised services-manager.json.")
  const key = deriveKey(passphrase, manifest.kdf)
  try {
    if (openBuffer(key, Buffer.from(manifest.check, "base64")).toString() === CHECK_TEXT) return key
  } catch {
    // fall through
  }
  throw new Error("The passphrase doesn't match the one used for the backups already at this destination.")
}

export const encryptBuffer = sealBuffer
export const decryptBuffer = openBuffer

/** Encrypt a file to another file (streaming). */
export async function encryptFile(key: Buffer, src: string, dest: string): Promise<void> {
  const iv = crypto.randomBytes(IV_LEN)
  const c = crypto.createCipheriv("aes-256-gcm", key, iv)
  const out = createWriteStream(/* turbopackIgnore: true */ dest, { mode: 0o600 })
  out.write(Buffer.concat([MAGIC, iv]))
  await pipeline(createReadStream(/* turbopackIgnore: true */ src), c, out, { end: false })
  await new Promise<void>((resolve, reject) => out.end(c.getAuthTag(), (err?: Error | null) => (err ? reject(err) : resolve())))
}

/**
 * Decrypt a file to another file (streaming). The tag is checked at the end;
 * on failure the partial output is removed, so a tampered or truncated file
 * never leaves a usable-looking result.
 */
export async function decryptFile(key: Buffer, src: string, dest: string): Promise<void> {
  const { size } = await fs.stat(/* turbopackIgnore: true */ src)
  const head = MAGIC.length + IV_LEN
  if (size < head + TAG_LEN) throw new Error("Encrypted file is truncated.")
  const fh = await fs.open(/* turbopackIgnore: true */ src, "r")
  try {
    const prefix = Buffer.alloc(head)
    const tag = Buffer.alloc(TAG_LEN)
    await fh.read(prefix, 0, head, 0)
    await fh.read(tag, 0, TAG_LEN, size - TAG_LEN)
    if (!prefix.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Not an encrypted Services Manager file.")
    const d = crypto.createDecipheriv("aes-256-gcm", key, prefix.subarray(MAGIC.length))
    d.setAuthTag(tag)
    try {
      await pipeline(createReadStream(/* turbopackIgnore: true */ src, { start: head, end: size - TAG_LEN - 1 }), d, createWriteStream(/* turbopackIgnore: true */ dest, { mode: 0o600 }))
    } catch {
      await fs.rm(/* turbopackIgnore: true */ dest, { force: true })
      throw new Error("Decryption failed: the file is damaged or the passphrase is wrong.")
    }
  } finally {
    await fh.close()
  }
}
