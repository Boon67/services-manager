/**
 * Outgoing email over the SMTP server configured in Settings → Email
 * (`email_settings`, one row). The password never leaves the server: the API
 * returns only whether one is set.
 */

import nodemailer from "nodemailer"
import { queryPg } from "@/lib/db"
import { HttpError } from "@/lib/errors"
import { decryptSecret, encryptSecret, isEncrypted } from "@/lib/secrets"

export const SMTP_SECURITY = ["STARTTLS", "TLS", "NONE"] as const

export interface EmailSettings {
  enabled: boolean
  host: string | null
  port: number
  security: (typeof SMTP_SECURITY)[number]
  username: string | null
  password: string | null
  fromAddress: string | null
  fromName: string | null
  replyTo: string | null
}

export type PublicEmailSettings = Omit<EmailSettings, "password"> & { passwordSet: boolean; ready: boolean }

export const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/

export async function getEmailSettings(): Promise<EmailSettings> {
  const rows = await queryPg<Record<string, unknown>>(
    `SELECT enabled, host, port, security, username, password, from_address, from_name, reply_to FROM email_settings WHERE id`,
  )
  const r = rows[0] ?? {}
  const stored = (r.password as string) ?? null
  // One-time upgrade of a password saved before encryption existed.
  if (stored && !isEncrypted(stored)) {
    await queryPg("UPDATE email_settings SET password = $1 WHERE id", [encryptSecret(stored)])
  }
  return {
    enabled: !!r.enabled,
    host: (r.host as string) ?? null,
    port: Number(r.port ?? 587),
    security: ((r.security as string) ?? "STARTTLS") as EmailSettings["security"],
    username: (r.username as string) ?? null,
    password: decryptSecret(stored),
    fromAddress: (r.from_address as string) ?? null,
    fromName: (r.from_name as string) ?? null,
    replyTo: (r.reply_to as string) ?? null,
  }
}

export function isReady(s: EmailSettings): boolean {
  return s.enabled && !!s.host && !!s.fromAddress
}

export function toPublic(s: EmailSettings): PublicEmailSettings {
  const { password, ...rest } = s
  return { ...rest, passwordSet: !!password, ready: isReady(s) }
}

function transport(s: EmailSettings) {
  return nodemailer.createTransport({
    host: s.host!,
    port: s.port,
    secure: s.security === "TLS",
    requireTLS: s.security === "STARTTLS",
    ignoreTLS: s.security === "NONE",
    auth: s.username ? { user: s.username, pass: s.password ?? "" } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  })
}

export interface OutgoingEmail {
  to: string
  subject: string
  text: string
  attachments?: { filename: string; content: Buffer; contentType: string }[]
}

/** Sends one message. Throws HttpError(409) if email isn't configured, or the SMTP error. */
export async function sendEmail(msg: OutgoingEmail, settings?: EmailSettings): Promise<{ messageId: string }> {
  const s = settings ?? (await getEmailSettings())
  if (!isReady(s)) throw new HttpError(409, "Email isn't set up yet. The owner can configure it in Settings → Email.")
  if (!EMAIL_RE.test(msg.to)) throw new HttpError(400, "Recipient email address looks invalid.")
  const info = await transport(s).sendMail({
    from: s.fromName ? { name: s.fromName, address: s.fromAddress! } : s.fromAddress!,
    replyTo: s.replyTo || undefined,
    to: msg.to,
    subject: msg.subject,
    text: msg.text,
    attachments: msg.attachments,
  })
  return { messageId: info.messageId }
}

/** SMTP errors can echo server banners; keep what we store and show short. */
export function smtpErrorMessage(e: unknown): string {
  if (e instanceof HttpError) return e.message
  const err = e as { code?: string; responseCode?: number; message?: string }
  if (err.code === "EAUTH") return "The mail server rejected the username or password."
  if (err.code === "ECONNECTION" || err.code === "ETIMEDOUT" || err.code === "ESOCKET" || err.code === "EDNS")
    return `Couldn't connect to the mail server (${err.code}). Check the host, port and security setting.`
  return (err.message ?? "Sending failed").slice(0, 300)
}
