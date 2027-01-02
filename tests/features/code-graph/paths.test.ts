/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs"
import { join } from "node:path"

import {
  hasJsonExtension,
  isUnderCodeGraphOutputDir,
  scrubRoot,
  toPosix,
  toToolRelativePath,
} from "../../../src/features/code-graph/paths"

const TEST_ROOT_BASE = "/tmp/opencode"
const createdRoots: string[] = []

function createRoot(name: string): string {
  mkdirSync(TEST_ROOT_BASE, { recursive: true })
  const root = mkdtempSync(join(TEST_ROOT_BASE, `code-graph-paths-${name}-`))
  createdRoots.push(root)
  return root
}

afterEach(() => {
  while (createdRoots.length > 0) {
    const root = createdRoots.pop()
    if (root && existsSync(root)) rmSync(root, { recursive: true, force: true })
  }
})

describe("toToolRelativePath", () => {
  test("returns the default output path relative to the root with POSIX separators", () => {
    //#given
    const root = createRoot("default-output")
    const absolutePath = join(root, ".matrixx/code-graph/knowledge-graph.json")

    //#when
    const relativePath = toToolRelativePath(root, absolutePath)

    //#then
    expect(relativePath).toBe(".matrixx/code-graph/knowledge-graph.json")
    expect(relativePath.startsWith("/")).toBe(false)
    expect(relativePath.includes("\\")).toBe(false)
  })

  test("returns a dot for the root itself", () => {
    //#given
    const root = createRoot("same-path")

    //#when
    const relativePath = toToolRelativePath(root, root)

    //#then
    expect(relativePath).toBe(".")
  })

  test("never returns an absolute path when the candidate is outside the root", () => {
    //#given
    const root = createRoot("outside")

    //#when
    const relativePath = toToolRelativePath(root, "/etc/passwd")

    //#then
    expect(relativePath).toBe("passwd")
    expect(relativePath.startsWith("/")).toBe(false)
  })
})

describe("toPosix", () => {
  test("preserves forward-slash paths", () => {
    //#given
    const value = "src/code-graph/paths.ts"

    //#when
    const result = toPosix(value)

    //#then
    expect(result).toBe("src/code-graph/paths.ts")
  })
})

describe("scrubRoot", () => {
  test("replaces both real and lexical root prefixes in free text", () => {
    //#given
    const root = createRoot("scrub")
    const real = realpathSync(root)
    const text = `failed at ${root}/src/a.ts and ${real}/src/b.ts`

    //#when
    const scrubbed = scrubRoot(text, root)

    //#then
    expect(scrubbed).not.toContain(root)
    expect(scrubbed).not.toContain(real)
    expect(scrubbed).toContain("./src/a.ts")
    expect(scrubbed).toContain("./src/b.ts")
  })

  test("replaces every occurrence of the root prefix", () => {
    //#given
    const root = createRoot("scrub-repeat")
    const text = `${root}/one ${root}/two ${root}`

    //#when
    const scrubbed = scrubRoot(text, root)

    //#then
    expect(scrubbed).not.toContain(root)
    expect(scrubbed).toBe("./one ./two .")
  })
})

describe("isUnderCodeGraphOutputDir", () => {
  test("detects paths equal to or nested under .matrixx/code-graph", () => {
    //#given
    const root = createRoot("matrixx")
    const rootReal = realpathSync(root)

    //#when / #then
    expect(isUnderCodeGraphOutputDir(rootReal, join(rootReal, ".matrixx/code-graph"))).toBe(true)
    expect(
      isUnderCodeGraphOutputDir(rootReal, join(rootReal, ".matrixx/code-graph/knowledge-graph.json")),
    ).toBe(true)
    expect(isUnderCodeGraphOutputDir(rootReal, join(rootReal, ".matrixx/tasks/T-x.json"))).toBe(false)
    expect(isUnderCodeGraphOutputDir(rootReal, join(rootReal, ".matrixx/other.json"))).toBe(false)
    expect(isUnderCodeGraphOutputDir(rootReal, join(rootReal, "src/index.ts"))).toBe(false)
    expect(isUnderCodeGraphOutputDir(rootReal, join(rootReal, ".matrixx-backup/graph.json"))).toBe(false)
  })
})

describe("hasJsonExtension", () => {
  test("accepts .json case-insensitively and rejects other extensions", () => {
    //#given / #when / #then
    expect(hasJsonExtension("graph.json")).toBe(true)
    expect(hasJsonExtension("docs/CODE-GRAPH.JSON")).toBe(true)
    expect(hasJsonExtension("graph.jsonc")).toBe(false)
    expect(hasJsonExtension("graph.ts")).toBe(false)
    expect(hasJsonExtension("graph")).toBe(false)
  })
})
