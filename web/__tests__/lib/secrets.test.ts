import { describe, expect, it } from "vitest"
import crypto from "node:crypto"
import { encryptSecret, decryptSecret, isEncrypted } from "@/lib/secrets"

// The key is read lazily on first use, so setting it here is early enough.
process.env.SM_SECRET_KEY = crypto.randomBytes(32).toString("base64")

describe("secrets", () => {
  it("round-trips and doesn't store plain text", () => {
    const enc = encryptSecret("hunter2-app-password")!
    expect(isEncrypted(enc)).toBe(true)
    expect(enc).not.toContain("hunter2")
    expect(decryptSecret(enc)).toBe("hunter2-app-password")
  })
  it("uses a fresh IV each time", () => expect(encryptSecret("x")).not.toBe(encryptSecret("x")))
  it("reads legacy plain text as-is", () => expect(decryptSecret("old-plain")).toBe("old-plain"))
  it("returns null for tampered values", () => {
    const enc = encryptSecret("secret")!
    expect(decryptSecret(enc.slice(0, -4) + "AAAA")).toBeNull()
  })
  it("keeps empty/null as-is", () => {
    expect(encryptSecret(null)).toBeNull()
    expect(encryptSecret("")).toBe("")
  })
})
