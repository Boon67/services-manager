import { describe, expect, it } from "vitest"
import { generateTempPassword, hashPassword, validatePassword, verifyPassword } from "@/lib/password"

describe("password hashing", () => {
  it("verifies the right password and rejects the wrong one", async () => {
    const hash = await hashPassword("correct horse")
    expect(hash.startsWith("scrypt$")).toBe(true)
    expect(await verifyPassword("correct horse", hash)).toBe(true)
    expect(await verifyPassword("wrong horse", hash)).toBe(false)
  })

  it("salts each hash", async () => {
    expect(await hashPassword("same-password")).not.toBe(await hashPassword("same-password"))
  })

  it("rejects missing or malformed hashes", async () => {
    expect(await verifyPassword("x", null)).toBe(false)
    expect(await verifyPassword("x", "plaintext")).toBe(false)
  })

  it("enforces minimum length", () => {
    expect(validatePassword("short")).toMatch(/at least/)
    expect(validatePassword("long enough")).toBeNull()
  })

  it("generates valid temporary passwords", () => {
    const p = generateTempPassword()
    expect(p).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/)
    expect(validatePassword(p)).toBeNull()
  })
})
