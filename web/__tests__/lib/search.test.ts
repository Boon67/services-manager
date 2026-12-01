import { describe, expect, it } from "vitest"
import { matchesQuery, normalize } from "@/components/data-table"

describe("matchesQuery", () => {
  it("matches partial, case-insensitive text", () => {
    expect(matchesQuery("Maria Chen 100 Maple St", "mar")).toBe(true)
    expect(matchesQuery("Maria Chen", "CHE")).toBe(true)
  })
  it("requires every term, in any order", () => {
    expect(matchesQuery("Maria Chen 100 Maple St", "maple chen")).toBe(true)
    expect(matchesQuery("Maria Chen 100 Maple St", "maple kim")).toBe(false)
  })
  it("ignores accents and blank queries", () => {
    expect(normalize("José")).toBe("jose")
    expect(matchesQuery("José Núñez", "jose nunez")).toBe(true)
    expect(matchesQuery("anything", "   ")).toBe(true)
  })
})
