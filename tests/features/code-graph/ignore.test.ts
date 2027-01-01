/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { enumerateSourceFiles, isSkippedDirName, languageForFile } from "../../../src/features/code-graph/ignore"
import { CODE_GRAPH_SKIP_DIRS } from "../../../src/features/code-graph/constants"

const FIXTURE_ROOT = "/tmp/opencode"

function buildFixture(name: string): string {
  const root = mkdtempSync(join(FIXTURE_ROOT, `code-graph-${name}-`))
  mkdirSync(join(root, "src/nested"), { recursive: true })
  mkdirSync(join(root, "node_modules/pkg"), { recursive: true })
  mkdirSync(join(root, ".git/objects"), { recursive: true })
  mkdirSync(join(root, ".matrixx/code-graph"), { recursive: true })
  mkdirSync(join(root, "dist"), { recursive: true })
  mkdirSync(join(root, "vendor-lib"), { recursive: true })
  mkdirSync(join(root, "custom-out"), { recursive: true })
  mkdirSync(join(root, "big"), { recursive: true })
  mkdirSync(join(root, "real"), { recursive: true })

  writeFileSync(join(root, "src/a.ts"), "")
  writeFileSync(join(root, "src/b.js"), "")
  writeFileSync(join(root, "src/notes.txt"), "")
  writeFileSync(join(root, "src/nested/d.go"), "")
  writeFileSync(join(root, "src/nested/e.py"), "")
  writeFileSync(join(root, "node_modules/pkg/index.ts"), "")
  writeFileSync(join(root, ".git/objects/x"), "")
  writeFileSync(join(root, ".matrixx/code-graph/knowledge-graph.json"), "{}")
  writeFileSync(join(root, "dist/bundle.ts"), "")
  writeFileSync(join(root, "vendor-lib/lib.rs"), "")
  writeFileSync(join(root, "custom-out/graph.json"), "{}")
  writeFileSync(join(root, "custom-out/stray.ts"), "")

  for (let i = 0; i < 6; i++) {
    writeFileSync(join(root, "big", `f${i}.ts`), "")
  }

  writeFileSync(join(root, "real/keep.ts"), "")
  symlinkSync(join(root, "real"), join(root, "linked"))

  return root
}

describe("isSkippedDirName", () => {
  test("matches every configured skip dir", () => {
    //#given
    const names = [...CODE_GRAPH_SKIP_DIRS]

    //#when
    const results = names.map(isSkippedDirName)

    //#then
    expect(results.every(Boolean)).toBe(true)
  })

  test("does not skip ordinary source dirs", () => {
    //#given
    const name = "src"

    //#when
    const skipped = isSkippedDirName(name)

    //#then
    expect(skipped).toBe(false)
  })
})

describe("languageForFile", () => {
  test("maps shipped extensions to languages", () => {
    //#given
    const file = "src/a.ts"

    //#when
    const lang = languageForFile(file)

    //#then
    expect(lang).toBe("typescript")
  })

  test("returns null for non-shipped extensions", () => {
    //#given
    const file = "src/notes.txt"

    //#when
    const lang = languageForFile(file)

    //#then
    expect(lang).toBeNull()
  })
})

describe("enumerateSourceFiles", () => {
  test("excludes skip dirs, returns relative paths, filters extensions", () => {
    //#given
    const root = buildFixture("exclude")
    const output = join(root, "out/graph.json")

    //#when
    const result = enumerateSourceFiles(root, { output })

    //#then
    expect(result.truncated).toBe(false)
    expect(result.files).toContain("src/a.ts")
    expect(result.files).toContain("src/b.js")
    expect(result.files).toContain("src/nested/d.go")
    expect(result.files).toContain("src/nested/e.py")
    expect(result.files).not.toContain("src/notes.txt")
    expect(result.files.some((f) => f.startsWith("node_modules/"))).toBe(false)
    expect(result.files.some((f) => f.startsWith(".git/"))).toBe(false)
    expect(result.files.some((f) => f.startsWith(".matrixx/"))).toBe(false)
    expect(result.files.some((f) => f.startsWith("dist/"))).toBe(false)
    rmSync(root, { recursive: true, force: true })
  })

  test("excludes the configured output path and its parent dir", () => {
    //#given
    const root = buildFixture("output")
    const output = join(root, "custom-out/graph.json")

    //#when
    const result = enumerateSourceFiles(root, { output })

    //#then
    expect(result.files.some((f) => f.startsWith("custom-out/"))).toBe(false)
    expect(result.files).not.toContain("custom-out/graph.json")
    expect(result.files).not.toContain("custom-out/stray.ts")
    rmSync(root, { recursive: true, force: true })
  })

  test("respects .gitignore patterns for files and directories", () => {
    //#given
    const root = buildFixture("gitignore")
    writeFileSync(join(root, ".gitignore"), "ignored.txt\nignored-dir/\n")
    writeFileSync(join(root, "ignored.txt"), "")
    mkdirSync(join(root, "ignored-dir"), { recursive: true })
    writeFileSync(join(root, "ignored-dir/thing.ts"), "")

    //#when
    const result = enumerateSourceFiles(root, { output: join(root, "out/graph.json") })

    //#then
    expect(result.files).not.toContain("ignored.txt")
    expect(result.files.some((f) => f.startsWith("ignored-dir/"))).toBe(false)
    expect(result.files).toContain("src/a.ts")
    rmSync(root, { recursive: true, force: true })
  })

  test("respects nested .gitignore files in subdirectories", () => {
    //#given
    const root = buildFixture("nested-ignore")
    writeFileSync(join(root, "src/.gitignore"), "generated.ts\n")
    writeFileSync(join(root, "src/generated.ts"), "")

    //#when
    const result = enumerateSourceFiles(root, { output: join(root, "out/graph.json") })

    //#then
    expect(result.files).not.toContain("src/generated.ts")
    expect(result.files).toContain("src/a.ts")
    rmSync(root, { recursive: true, force: true })
  })

  test("filters to a configured language subset", () => {
    //#given
    const root = buildFixture("langs")

    //#when
    const result = enumerateSourceFiles(root, {
      output: join(root, "out/graph.json"),
      languages: ["python"],
    })

    //#then
    expect(result.files).toEqual(["src/nested/e.py"])
    rmSync(root, { recursive: true, force: true })
  })

  test("truncates at max_files and reports the truncation", () => {
    //#given
    const root = buildFixture("truncate")

    //#when
    const result = enumerateSourceFiles(root, {
      output: join(root, "out/graph.json"),
      maxFiles: 3,
    })

    //#then
    expect(result.files).toHaveLength(3)
    expect(result.truncated).toBe(true)
    rmSync(root, { recursive: true, force: true })
  })

  test("does not report truncation when the cap is not reached", () => {
    //#given
    const root = buildFixture("no-truncate")

    //#when
    const result = enumerateSourceFiles(root, {
      output: join(root, "out/graph.json"),
      maxFiles: 500,
    })

    //#then
    expect(result.files.length).toBeGreaterThan(3)
    expect(result.truncated).toBe(false)
    rmSync(root, { recursive: true, force: true })
  })

  test("treats a directory named .gitignore as absent rules", () => {
    //#given
    const root = buildFixture("gitignore-dir")
    mkdirSync(join(root, ".gitignore"), { recursive: true })
    writeFileSync(join(root, "plain.ts"), "")

    //#when
    const result = enumerateSourceFiles(root, { output: join(root, "out/graph.json") })

    //#then
    expect(result.files).toContain("src/a.ts")
    expect(result.files).toContain("plain.ts")
    rmSync(root, { recursive: true, force: true })
  })

  test("does not follow symlinks out of the workspace root", () => {
    //#given
    const root = buildFixture("symlink")

    //#when
    const result = enumerateSourceFiles(root, { output: join(root, "out/graph.json") })

    //#then
    expect(result.files.some((f) => f.startsWith("linked/"))).toBe(false)
    expect(result.files).toContain("real/keep.ts")
    rmSync(root, { recursive: true, force: true })
  })

  test("inherits a nested .gitignore rule set into deeper subdirectories", () => {
    //#given
    const root = buildFixture("nested-ignore-inherit")
    mkdirSync(join(root, "sub/deep"), { recursive: true })
    writeFileSync(join(root, "sub/.gitignore"), "*.gen.ts\n")
    writeFileSync(join(root, "sub/deep/hidden.gen.ts"), "")
    writeFileSync(join(root, "sub/deep/kept.ts"), "")

    //#when
    const result = enumerateSourceFiles(root, { output: join(root, "out/graph.json") })

    //#then
    expect(result.files).not.toContain("sub/deep/hidden.gen.ts")
    expect(result.files).toContain("sub/deep/kept.ts")
    rmSync(root, { recursive: true, force: true })
  })

  test("excludes an output path whose directory name starts with two dots", () => {
    //#given
    const root = buildFixture("dotdot-output")
    mkdirSync(join(root, "..out"), { recursive: true })
    writeFileSync(join(root, "..out/graph.json"), "{}")
    writeFileSync(join(root, "..out/stray.ts"), "")

    //#when
    const result = enumerateSourceFiles(root, { output: join(root, "..out/graph.json") })

    //#then
    expect(result.files.some((f) => f.startsWith("..out/"))).toBe(false)
    rmSync(root, { recursive: true, force: true })
  })
})
