/// <reference types="bun-types" />
import { describe, test, expect } from "bun:test"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
const ROOT = join(import.meta.dir, "../../..")
const DIST_DIR = join(ROOT, "dist")
const PKG = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
  scripts: Record<string, string>
}
// All shipped grammar packages plus the runtime engines and the TypeScript
// compiler. web-tree-sitter MUST be external too — bundling it breaks its
// wasm lookup.
const EXTERNAL_PACKAGES = [
  "web-tree-sitter",
  "typescript",
  "tree-sitter-typescript",
  "tree-sitter-javascript",
  "tree-sitter-python",
  "tree-sitter-go",
  "tree-sitter-rust",
  "tree-sitter-java",
] as const

function assertAllExternal(script: string): void {
  for (const pkg of EXTERNAL_PACKAGES) {
    const re = new RegExp(`--external(?:\\s|=)["']?${pkg.replace(/[/.]/g, "\\$&")}["']?(\\s|$)`)
    expect(re.test(script), `missing --external ${pkg} in "${script}"`).toBe(true)
  }
}

function listDistJsFiles(): string[] {
  const files: string[] = []
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) walk(path)
      else if (entry.name.endsWith(".js")) files.push(path)
    }
  }
  walk(DIST_DIR)
  return files
}

function readAllDistJs(): string {
  return listDistJsFiles()
    .map((file) => readFileSync(file, "utf8"))
    .join("\n")
}

describe("code-graph build externals", () => {
  test("build:plugin externalizes web-tree-sitter, typescript and every shipped grammar with splitting", () => {
    //#given
    const script = PKG.scripts["build:plugin"]
    //#when
    //#then
    expect(script).toBeTruthy()
    expect(script).toContain("--splitting")
    assertAllExternal(script)
  })

  test("build:tools externalizes web-tree-sitter, typescript and every shipped grammar", () => {
    //#given
    const script = PKG.scripts["build:tools"]
    //#when
    //#then
    expect(script).toBeTruthy()
    assertAllExternal(script)
  })

  test("build chain copies THIRD_PARTY_NOTICES.md and vendor LICENSE into dist/", () => {
    //#given
    const script = PKG.scripts["build"]
    //#when
    //#then
    expect(script).toBeTruthy()
    expect(script).toContain("cp THIRD_PARTY_NOTICES.md dist/")
    expect(script).toContain("cp src/features/code-graph/vendor/LICENSE dist/licenses/code-graph/LICENSE")
  })
})

// dist/ is produced by `bun run build`. When it exists (after a build) the
// artifact assertions run and fail hard; the suite stays runnable in the
// pre-build CI test job when no dist directory has been produced yet.
describe.skipIf(!existsSync(DIST_DIR))("code-graph built dist guards", () => {
  test("dist/ contains no inlined .wasm and ships notices", () => {
    //#given
    const files: string[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) walk(path)
        else files.push(path)
      }
    }
    walk(DIST_DIR)

    //#when
    const wasmFiles = files.filter((file) => file.endsWith(".wasm"))

    //#then
    expect(existsSync(join(ROOT, "dist/index.js"))).toBe(true)
    expect(wasmFiles).toEqual([])
    expect(existsSync(join(ROOT, "dist/licenses/code-graph/LICENSE"))).toBe(true)
    const notices = readFileSync(join(ROOT, "dist/THIRD_PARTY_NOTICES.md"), "utf8")
    expect(notices).toContain("Understand-Anything")
    expect(notices).toContain("MIT License")
  })

  test("all dist JS bundles keep external specifiers instead of inlining them", () => {
    //#given
    const jsFiles = listDistJsFiles()

    //#when
    const bundleText = readAllDistJs()

    //#then
    const webTreeSitterSpecifier = /(?:from|import\(|require\()\s*["']web-tree-sitter["']/
    const typescriptSpecifier = /(?:from|import\(|require\()\s*["']typescript["']/
    expect(jsFiles.length).toBeGreaterThan(0)
    expect(webTreeSitterSpecifier.test(bundleText)).toBe(true)
    expect(typescriptSpecifier.test(bundleText)).toBe(true)
    for (const pkg of EXTERNAL_PACKAGES.filter((name) => name.startsWith("tree-sitter-"))) {
      const literal = new RegExp('"' + pkg + '"')
      expect(literal.test(bundleText), "missing external grammar literal " + pkg).toBe(true)
    }
  })
})
