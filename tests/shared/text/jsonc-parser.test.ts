/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { detectOrPreferredConfigFile } from "../../../src/shared/text/jsonc-parser"

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "jsonc-parser-"))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("detectOrPreferredConfigFile", () => {
  test("falls back to .jsonc when neither file exists", () => {
    //#given an empty directory with no config file
    const base = join(makeTempDir(), "matrixx")

    //#when detecting the config file
    const result = detectOrPreferredConfigFile(base)

    //#then the preferred .jsonc path and format are returned
    expect(result.format).toBe("jsonc")
    expect(result.path).toBe(`${base}.jsonc`)
  })

  test("keeps an existing .json file", () => {
    //#given a base path whose legacy .json file exists
    const base = join(makeTempDir(), "matrixx")
    writeFileSync(`${base}.json`, "{}\n")

    //#when detecting the config file
    const result = detectOrPreferredConfigFile(base)

    //#then the existing .json path is returned
    expect(result.format).toBe("json")
    expect(result.path).toBe(`${base}.json`)
  })

  test("keeps an existing .jsonc file", () => {
    //#given a base path whose .jsonc file exists
    const base = join(makeTempDir(), "matrixx")
    writeFileSync(`${base}.jsonc`, "{}\n")

    //#when detecting the config file
    const result = detectOrPreferredConfigFile(base)

    //#then the existing .jsonc path is returned
    expect(result.format).toBe("jsonc")
    expect(result.path).toBe(`${base}.jsonc`)
  })

  test("prefers .jsonc when both files exist", () => {
    //#given a base path with both config variants
    const base = join(makeTempDir(), "matrixx")
    writeFileSync(`${base}.jsonc`, "{}\n")
    writeFileSync(`${base}.json`, "{}\n")

    //#when detecting the config file
    const result = detectOrPreferredConfigFile(base)

    //#then the .jsonc file wins
    expect(result.format).toBe("jsonc")
    expect(result.path).toBe(`${base}.jsonc`)
  })
})
