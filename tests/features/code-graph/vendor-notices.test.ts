/// <reference types="bun-types" />
import { describe, test, expect } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

const ROOT = join(import.meta.dir, "../../..")
const VENDOR = join(ROOT, "src/features/code-graph/vendor")
const UPSTREAM_URL = "https://github.com/KnowifyLab/Understand-Anything"
const UPSTREAM_SHA = "c52a8315e7e6df3c56cac6313a3d3dd9cbd7900a"

describe("code-graph vendored notices", () => {
  test("ships upstream MIT LICENSE beside vendored sources", () => {
    //#given
    const licensePath = join(VENDOR, "LICENSE")

    //#when
    const exists = existsSync(licensePath)
    const content = exists ? readFileSync(licensePath, "utf8") : ""

    //#then
    expect(exists).toBe(true)
    expect(content).toContain("MIT License")
    expect(content).toContain("Yuxiang Lin")
  })

  test("THIRD_PARTY_NOTICES.md credits upstream with URL, SHA, and MIT text", () => {
    //#given
    const noticesPath = join(ROOT, "THIRD_PARTY_NOTICES.md")

    //#when
    const content = readFileSync(noticesPath, "utf8")

    //#then
    expect(content).toContain(UPSTREAM_URL)
    expect(content).toContain(UPSTREAM_SHA)
    expect(content).toContain("MIT License")
    expect(content).toContain("THE SOFTWARE IS PROVIDED \"AS IS\"")
  })

  test("vendor README records upstream URL and commit SHA", () => {
    //#given
    const readmePath = join(VENDOR, "README.md")

    //#when
    const content = readFileSync(readmePath, "utf8")

    //#then
    expect(content).toContain(UPSTREAM_URL)
    expect(content).toContain(UPSTREAM_SHA)
  })
})
