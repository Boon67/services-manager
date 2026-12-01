/**
 * Where offsite backups are kept: an S3-compatible bucket or a local folder
 * (normally a USB drive). Both expose the same small interface over
 * slash-separated keys, relative to the configured prefix.
 */

import { createReadStream, createWriteStream } from "node:fs"
import fs from "node:fs/promises"
import path from "node:path"
import { pipeline } from "node:stream/promises"
import type { Readable } from "node:stream"
import {
  DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client,
} from "@aws-sdk/client-s3"

export interface RemoteObject { key: string; size: number; modified: string | null }

export interface Store {
  readonly label: string
  putFile(key: string, file: string): Promise<void>
  putBuffer(key: string, data: Buffer): Promise<void>
  getFile(key: string, dest: string): Promise<void>
  /** null if the object doesn't exist. */
  getBuffer(key: string): Promise<Buffer | null>
  list(prefix: string): Promise<RemoteObject[]>
  remove(keys: string[]): Promise<void>
}

export interface S3Config { endpoint: string | null; region: string | null; bucket: string; prefix: string; accessKeyId: string; secretAccessKey: string }

const KEY_RE = /^[A-Za-z0-9._/-]+$/
function checkKey(key: string) {
  if (!KEY_RE.test(key) || key.split("/").some((p) => p === "" || p === "." || p === "..")) throw new Error(`Invalid object key: ${key}`)
}

export function cleanPrefix(p: string | null | undefined): string {
  const v = (p ?? "").trim().replace(/^\/+|\/+$/g, "")
  if (v && (!KEY_RE.test(v) || v.split("/").some((s) => s === "" || s === "." || s === ".."))) {
    throw new Error("The folder prefix may only contain letters, numbers, '.', '_', '-' and '/'.")
  }
  return v
}

export function s3Store(cfg: S3Config): Store {
  const client = new S3Client({
    region: cfg.region || "us-east-1",
    endpoint: cfg.endpoint || undefined,
    // Custom endpoints (B2, Wasabi, R2, MinIO) are most reliable with path-style URLs.
    forcePathStyle: !!cfg.endpoint,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    maxAttempts: 4,
  })
  const prefix = cleanPrefix(cfg.prefix)
  const full = (key: string) => {
    checkKey(key)
    return prefix ? `${prefix}/${key}` : key
  }
  const isMissing = (e: unknown) => {
    const err = e as { name?: string; $metadata?: { httpStatusCode?: number } }
    return err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404
  }
  return {
    label: `s3://${cfg.bucket}${prefix ? `/${prefix}` : ""}`,
    async putFile(key, file) {
      const { size } = await fs.stat(/* turbopackIgnore: true */ file)
      await client.send(new PutObjectCommand({ Bucket: cfg.bucket, Key: full(key), Body: createReadStream(/* turbopackIgnore: true */ file), ContentLength: size }))
    },
    async putBuffer(key, data) {
      await client.send(new PutObjectCommand({ Bucket: cfg.bucket, Key: full(key), Body: data, ContentLength: data.length }))
    },
    async getFile(key, dest) {
      const res = await client.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: full(key) }))
      await pipeline(res.Body as Readable, createWriteStream(/* turbopackIgnore: true */ dest, { mode: 0o600 }))
    },
    async getBuffer(key) {
      try {
        const res = await client.send(new GetObjectCommand({ Bucket: cfg.bucket, Key: full(key) }))
        return Buffer.from(await res.Body!.transformToByteArray())
      } catch (e) {
        if (isMissing(e)) return null
        throw e
      }
    },
    async list(sub) {
      const out: RemoteObject[] = []
      const base = prefix ? `${prefix}/` : ""
      let token: string | undefined
      do {
        const res = await client.send(new ListObjectsV2Command({ Bucket: cfg.bucket, Prefix: base + sub, ContinuationToken: token }))
        for (const o of res.Contents ?? []) {
          if (o.Key) out.push({ key: o.Key.slice(base.length), size: Number(o.Size ?? 0), modified: o.LastModified?.toISOString() ?? null })
        }
        token = res.IsTruncated ? res.NextContinuationToken : undefined
      } while (token)
      return out
    },
    async remove(keys) {
      for (let i = 0; i < keys.length; i += 1000) {
        const batch = keys.slice(i, i + 1000)
        if (!batch.length) continue
        const res = await client.send(new DeleteObjectsCommand({
          Bucket: cfg.bucket, Delete: { Objects: batch.map((k) => ({ Key: full(k) })), Quiet: true },
        }))
        if (res.Errors?.length) throw new Error(`Couldn't delete ${res.Errors.length} old file(s): ${res.Errors[0].Message ?? res.Errors[0].Code}`)
      }
    },
  }
}

/**
 * Folders must be under /media or /mnt (where USB drives mount), so a typo
 * can't point backups at the system disk. SM_OFFSITE_FOLDER_ROOTS overrides
 * the allowed roots (colon-separated) — used by tests.
 */
export function allowedFolderRoots(): string[] {
  return (process.env.SM_OFFSITE_FOLDER_ROOTS ?? "/media:/mnt").split(":").filter(Boolean)
}

export function checkFolderPath(folder: string): string {
  const resolved = path.resolve(folder)
  if (!allowedFolderRoots().some((root) => resolved.startsWith(root.replace(/\/+$/, "") + "/"))) {
    throw new Error(`The backup folder must be on a drive mounted under ${allowedFolderRoots().join(" or ")} (for example /media/usb/backups).`)
  }
  return resolved
}

export function folderStore(folder: string, prefix: string): Store {
  const base = path.join(checkFolderPath(folder), cleanPrefix(prefix))
  const file = (key: string) => {
    checkKey(key)
    return path.join(base, ...key.split("/"))
  }
  const atomicWrite = async (dest: string, write: (tmp: string) => Promise<void>) => {
    await fs.mkdir(/* turbopackIgnore: true */ path.dirname(dest), { recursive: true, mode: 0o700 })
    const tmp = `${dest}.partial`
    await write(tmp)
    await fs.rename(/* turbopackIgnore: true */ tmp, dest)
  }
  return {
    label: base,
    putFile: (key, src) => atomicWrite(file(key), (tmp) => fs.copyFile(/* turbopackIgnore: true */ src, tmp)),
    putBuffer: (key, data) => atomicWrite(file(key), (tmp) => fs.writeFile(/* turbopackIgnore: true */ tmp, data, { mode: 0o600 })),
    async getFile(key, dest) {
      await fs.copyFile(/* turbopackIgnore: true */ file(key), dest)
    },
    async getBuffer(key) {
      try {
        return await fs.readFile(/* turbopackIgnore: true */ file(key))
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null
        throw e
      }
    },
    async list(sub) {
      const dir = path.dirname(file(`${sub}x`))
      let names: string[] = []
      try {
        names = await fs.readdir(/* turbopackIgnore: true */ dir)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return []
        throw e
      }
      const rel = path.relative(base, dir).split(path.sep).filter(Boolean).join("/")
      const out: RemoteObject[] = []
      for (const n of names) {
        if (n.endsWith(".partial")) continue
        const key = rel ? `${rel}/${n}` : n
        if (!key.startsWith(sub)) continue
        const st = await fs.stat(/* turbopackIgnore: true */ path.join(dir, n))
        if (st.isFile()) out.push({ key, size: st.size, modified: st.mtime.toISOString() })
      }
      return out
    },
    async remove(keys) {
      await Promise.all(keys.map((k) => fs.rm(/* turbopackIgnore: true */ file(k), { force: true })))
    },
  }
}
