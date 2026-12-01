import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { validateFilePlugin } from "../../../src/cli/doctor/checks/plugin"

const dirs: string[] = []

function makeDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "plugin-check-"))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("validateFilePlugin", () => {
  //#given a non file:// plugin id
  test("ignores package ids", () => {
    //#when validating
    const result = validateFilePlugin("opencode-matrixx-v2")
    //#then no filesystem validation applies
    expect(result).toBeNull()
  })

  //#given a local install that registers the bundle file directly
  test("accepts a file:// entry pointing at dist/index.js", () => {
    const dir = makeDir()
    mkdirSync(join(dir, "dist"))
    const entry = join(dir, "dist", "index.js")
    writeFileSync(entry, "// bundle")

    //#when validating
    const result = validateFilePlugin(`file://${entry}`)

    //#then a file target is valid
    expect(result).toBeNull()
  })

  //#given a file:// entry pointing at a plugin directory with a build
  test("accepts a directory containing dist/index.js", () => {
    const dir = makeDir()
    mkdirSync(join(dir, "dist"))
    writeFileSync(join(dir, "dist", "index.js"), "// bundle")

    //#when validating
    const result = validateFilePlugin(`file://${dir}`)

    //#then the build satisfies the check
    expect(result).toBeNull()
  })

  //#given a directory entry without a build
  test("reports a missing build for a directory entry", () => {
    const dir = makeDir()

    //#when validating
    const result = validateFilePlugin(`file://${dir}`)

    //#then the message names the missing artifact
    expect(result).toContain("missing dist/index.js")
  })

  //#given a path that does not exist
  test("reports a missing target", () => {
    const dir = makeDir()

    //#when validating
    const result = validateFilePlugin(`file://${join(dir, "gone")}`)

    //#then the message says the target was not found
    expect(result).toContain("target not found")
  })
})
