/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import {
  CODE_GRAPH_MAX_FILE_BYTES,
  CODE_GRAPH_MAX_WARNINGS,
  CODE_GRAPH_SCHEMA_VERSION,
} from "../../../src/features/code-graph/constants"
import { indexWorkspace, type CodeGraphAnalyzer } from "../../../src/features/code-graph/indexer"
import type { AnalyzedFileResult } from "../../../src/features/code-graph/parser"
import { loadGraph } from "../../../src/features/code-graph/storage"
import type { IndexedKnowledgeGraph } from "../../../src/features/code-graph/types"
import type { StructuralAnalysis } from "../../../src/features/code-graph/vendor/types"

const FIXTURE_ROOT = "/tmp/opencode"
const OUTPUT_PATH = ".matrixx/code-graph/knowledge-graph.json"
const FIXED_TIMESTAMP = "2027-01-01T00:00:00.000Z"

const createdRoots: string[] = []

function createRoot(name: string, files: Record<string, string> = {}): string {
  mkdirSync(FIXTURE_ROOT, { recursive: true })
  const root = mkdtempSync(join(FIXTURE_ROOT, `code-graph-indexer-${name}-`))
  createdRoots.push(root)
  for (const [relativePath, content] of Object.entries(files)) {
    const absolutePath = join(root, relativePath)
    mkdirSync(dirname(absolutePath), { recursive: true })
    writeFileSync(absolutePath, content, "utf8")
  }
  return root
}

function emptyAnalysis(): StructuralAnalysis {
  return { functions: [], classes: [], imports: [], exports: [] }
}

function analyzedOk(
  path: string,
  language: NonNullable<AnalyzedFileResult["language"]>,
  analysis: StructuralAnalysis,
): AnalyzedFileResult {
  return { path, language, ok: true, analysis }
}

function analyzedSkip(
  path: string,
  language: NonNullable<AnalyzedFileResult["language"]>,
  reason: string,
): AnalyzedFileResult {
  return { path, language, ok: false, error: reason, analysis: emptyAnalysis() }
}

afterEach(() => {
  while (createdRoots.length > 0) {
    const root = createdRoots.pop()
    if (root && existsSync(root)) rmSync(root, { recursive: true, force: true })
  }
})

describe("indexWorkspace", () => {
  test("indexes fixture files, builds nodes and edges, and persists the graph", async () => {
    //#given
    const root = createRoot("happy", {
      "src/math.ts": "export function add(a: number, b: number) { return a + b }\n",
      "src/util.ts": "export class Counter { inc() {} }\n",
      "README.md": "# fixture\n",
    })
    const analyzer: CodeGraphAnalyzer = async (files) => ({
      files: files.map((file) => {
        if (file.path === "src/math.ts") {
          return analyzedOk(file.path, "typescript", {
            functions: [{ name: "add", lineRange: [1, 1], params: ["a", "b"] }],
            classes: [],
            imports: [{ source: "./util", specifiers: ["Counter"], lineNumber: 1 }],
            exports: [{ name: "add", lineNumber: 1 }],
          })
        }
        return analyzedOk(file.path, "typescript", {
          functions: [],
          classes: [{ name: "Counter", lineRange: [1, 1], methods: ["inc"], properties: [] }],
          imports: [],
          exports: [{ name: "Counter", lineNumber: 1 }],
        })
      }),
      skippedLanguages: [],
    })

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: OUTPUT_PATH, maxFiles: 10 },
      deps: { analyzer, now: () => new Date(FIXED_TIMESTAMP), gitHash: () => "abc123" },
    })

    //#then
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error("expected successful index result")
    expect(result.graphPath).toBe(OUTPUT_PATH)
    expect(result.filesIndexed).toBe(2)
    expect(result.filesSkipped).toBe(0)
    expect(result.nodes).toBe(4)
    expect(result.edges).toBe(3)
    expect(result.languages).toEqual(["typescript"])
    expect(result.skippedLanguages).toEqual([])
    expect(result.truncated).toBe(false)
    expect(result.durationMs).toBeGreaterThanOrEqual(0)
    expect(result.warnings).toEqual([])
    expect(Object.keys(result).sort()).toEqual([
      "durationMs",
      "edges",
      "filesIndexed",
      "filesSkipped",
      "graphPath",
      "languages",
      "nodes",
      "ok",
      "skippedLanguages",
      "truncated",
      "warnings",
    ])
    expect("graph" in result).toBe(false)

    const loaded = loadGraph(root, OUTPUT_PATH)
    expect(loaded.status).toBe("loaded")
    if (loaded.status !== "loaded") throw new Error("expected persisted graph")
    const graph = loaded.graph as IndexedKnowledgeGraph
    expect(loaded.lastAnalyzedAt).toBe(FIXED_TIMESTAMP)
    expect(graph.nodes.map((node) => node.id)).toContain("function:src/math.ts:add")
    expect(graph.nodes.map((node) => node.id)).toContain("class:src/util.ts:Counter")
    expect(graph.edges.filter((edge) => edge.type === "contains")).toHaveLength(2)
    expect(
      graph.edges.some(
        (edge) => edge.type === "imports" && edge.source === "file:src/math.ts" && edge.target === "file:src/util.ts",
      ),
    ).toBe(true)
    expect(graph.project.gitCommitHash).toBe("abc123")
    expect(graph.project.analyzedAt).toBe(FIXED_TIMESTAMP)
    expect(graph.source && "root" in graph.source).toBe(false)
    expect(graph.source?.schemaVersion).toBe(CODE_GRAPH_SCHEMA_VERSION)
    expect(graph.source?.timestamp).toBe(FIXED_TIMESTAMP)
    expect(graph.source?.filesIndexed).toBe(2)
    expect(graph.source?.skippedLanguages).toEqual([])
    expect(graph.source?.truncated).toBe(false)
    expect(graph.source?.warnings).toEqual([])
  })

  test("respects max_files and marks truncated indexes", async () => {
    //#given
    const root = createRoot("max-files", {
      "src/a.ts": "export const a = 1\n",
      "src/b.ts": "export const b = 2\n",
      "src/c.ts": "export const c = 3\n",
    })
    let seen: string[] = []
    const analyzer: CodeGraphAnalyzer = async (files) => {
      seen = files.map((file) => file.path)
      return {
        files: files.map((file) => analyzedOk(file.path, "typescript", emptyAnalysis())),
        skippedLanguages: [],
      }
    }

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: "graph.json", maxFiles: 2 },
      deps: { analyzer, now: () => new Date(FIXED_TIMESTAMP), gitHash: () => "hash" },
    })

    //#then
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error("expected successful index result")
    expect(seen).toHaveLength(2)
    expect(result.filesIndexed).toBe(2)
    expect(result.filesSkipped).toBe(0)
    expect(result.nodes).toBe(2)
    expect(result.edges).toBe(0)
    expect(result.truncated).toBe(true)
    expect(result.warnings.some((warning) => warning.includes("maxFiles=2"))).toBe(true)
  })

  test("propagates skipped language reports and counts skipped files", async () => {
    //#given
    const root = createRoot("skipped-language", {
      "src/main.ts": "export function main() {}\n",
      "src/native.rs": "fn main() {}\n",
    })
    const reason = "grammar unavailable: tree-sitter-rust"
    const analyzer: CodeGraphAnalyzer = async (files) => ({
      files: files.map((file) => {
        if (file.path === "src/native.rs") return analyzedSkip(file.path, "rust", reason)
        return analyzedOk(file.path, "typescript", {
          functions: [{ name: "main", lineRange: [1, 1], params: [] }],
          classes: [],
          imports: [],
          exports: [{ name: "main", lineNumber: 1 }],
        })
      }),
      skippedLanguages: [{ language: "rust", reason, files: 1 }],
    })

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: "graph.json", maxFiles: 10 },
      deps: { analyzer, now: () => new Date(FIXED_TIMESTAMP), gitHash: () => "hash" },
    })

    //#then
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error("expected successful index result")
    expect(result.filesIndexed).toBe(1)
    expect(result.filesSkipped).toBe(1)
    expect(result.skippedLanguages).toEqual([{ language: "rust", reason, files: 1 }])
    expect(result.warnings).toEqual([reason])
    expect(result.nodes).toBe(2)
    expect(result.edges).toBe(1)
    expect(result.languages).toEqual(["typescript"])
  })

  test("returns NO_FILES cleanly for an empty workspace", async () => {
    //#given
    const root = createRoot("empty")
    let analyzerCalled = false
    const analyzer: CodeGraphAnalyzer = async () => {
      analyzerCalled = true
      return { files: [], skippedLanguages: [] }
    }

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: OUTPUT_PATH },
      deps: { analyzer, now: () => new Date(FIXED_TIMESTAMP) },
    })

    //#then
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected NO_FILES failure")
    expect(result.error.code).toBe("NO_FILES")
    expect(analyzerCalled).toBe(false)
    expect(result.durationMs).toBeGreaterThanOrEqual(0)
    expect(existsSync(join(root, OUTPUT_PATH))).toBe(false)
  })

  test("returns NO_FILES when no supported source files exist", async () => {
    //#given
    const root = createRoot("no-sources", { "README.md": "# docs\n", "notes.txt": "plain\n" })
    const analyzer: CodeGraphAnalyzer = async () => ({ files: [], skippedLanguages: [] })

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: OUTPUT_PATH },
      deps: { analyzer, now: () => new Date(FIXED_TIMESTAMP) },
    })

    //#then
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected NO_FILES failure")
    expect(result.error.code).toBe("NO_FILES")
    expect(existsSync(join(root, OUTPUT_PATH))).toBe(false)
  })

  test("returns NO_FILES when every analyzed file is skipped", async () => {
    //#given
    const root = createRoot("all-skipped", { "src/native.rs": "fn main() {}\n" })
    const reason = "grammar unavailable: tree-sitter-rust"
    const analyzer: CodeGraphAnalyzer = async (files) => ({
      files: files.map((file) => analyzedSkip(file.path, "rust", reason)),
      skippedLanguages: [{ language: "rust", reason, files: files.length }],
    })

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: OUTPUT_PATH },
      deps: { analyzer, now: () => new Date(FIXED_TIMESTAMP), gitHash: () => "hash" },
    })

    //#then
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected NO_FILES failure")
    expect(result.error.code).toBe("NO_FILES")
    expect(result.warnings).toContain(reason)
    expect(existsSync(join(root, OUTPUT_PATH))).toBe(false)
  })

  test("returns OUTPUT_PATH_INVALID when output escapes the workspace root", async () => {
    //#given
    const root = createRoot("invalid-output", { "src/a.ts": "export const a = 1\n" })
    let analyzerCalled = false
    const analyzer: CodeGraphAnalyzer = async () => {
      analyzerCalled = true
      return { files: [], skippedLanguages: [] }
    }

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: "../escape.json" },
      deps: { analyzer, now: () => new Date(FIXED_TIMESTAMP) },
    })

    //#then
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected OUTPUT_PATH_INVALID failure")
    expect(result.error.code).toBe("OUTPUT_PATH_INVALID")
    expect(analyzerCalled).toBe(false)
  })

  test("records unreadable files as warnings and indexes remaining files", async () => {
    //#given
    const root = createRoot("read-failure", {
      "src/a.ts": "export const a = 1\n",
      "src/b.ts": "export const b = 2\n",
    })
    const analyzer: CodeGraphAnalyzer = async (files) => ({
      files: files.map((file) => analyzedOk(file.path, "typescript", emptyAnalysis())),
      skippedLanguages: [],
    })

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: "graph.json" },
      deps: {
        analyzer,
        readFile: (absolutePath: string) => {
          if (absolutePath.endsWith("a.ts")) throw new Error("permission denied")
          return readFileSync(absolutePath, "utf8")
        },
        now: () => new Date(FIXED_TIMESTAMP),
        gitHash: () => "hash",
      },
    })

    //#then
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error("expected successful index result")
    expect(result.filesIndexed).toBe(1)
    expect(result.filesSkipped).toBe(1)
    expect(result.warnings.some((warning) => warning.includes("src/a.ts"))).toBe(true)
    expect(result.warnings.some((warning) => warning.includes("permission denied"))).toBe(true)
  })

  test("skips files above the per-file size limit and reports a warning", async () => {
    //#given
    const root = createRoot("oversized", { "src/small.ts": "export const small = 1\n" })
    writeFileSync(join(root, "src/huge.ts"), "x".repeat(CODE_GRAPH_MAX_FILE_BYTES + 1))
    const analyzer: CodeGraphAnalyzer = async (files) => ({
      files: files.map((file) => analyzedOk(file.path, "typescript", emptyAnalysis())),
      skippedLanguages: [],
    })

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: "graph.json" },
      deps: { analyzer, now: () => new Date(FIXED_TIMESTAMP), gitHash: () => "hash" },
    })

    //#then
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error("expected successful index result")
    expect(result.filesIndexed).toBe(1)
    expect(result.filesSkipped).toBe(1)
    expect(
      result.warnings.some((warning) => warning.includes("src/huge.ts") && warning.includes("exceeds")),
    ).toBe(true)
  })

  test("caps warnings and appends an overflow summary", async () => {
    //#given
    const totalFiles = CODE_GRAPH_MAX_WARNINGS + 5
    const files: Record<string, string> = {}
    for (let index = 0; index < totalFiles; index++) {
      files["src/f" + index + ".ts"] = "export const value = 1\n"
    }
    const root = createRoot("warning-cap", files)
    const analyzer: CodeGraphAnalyzer = async (sources) => ({
      files: sources.map((file) => analyzedOk(file.path, "typescript", emptyAnalysis())),
      skippedLanguages: [],
    })

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: "graph.json" },
      deps: {
        analyzer,
        readFile: (absolutePath) => {
          if (absolutePath.endsWith("f0.ts")) return "export const kept = 1\n"
          throw new Error("unreadable")
        },
        now: () => new Date(FIXED_TIMESTAMP),
        gitHash: () => "hash",
      },
    })

    //#then
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error("expected successful index result")
    expect(result.filesIndexed).toBe(1)
    expect(result.warnings).toHaveLength(CODE_GRAPH_MAX_WARNINGS + 1)
    expect(result.warnings[result.warnings.length - 1]).toBe("…" + (totalFiles - 1 - CODE_GRAPH_MAX_WARNINGS) + " more")
  })

  test("returns INDEX_FAILED when the analyzer throws", async () => {
    //#given
    const root = createRoot("analyzer-throws", { "src/a.ts": "export const a = 1\n" })
    const analyzer: CodeGraphAnalyzer = async () => {
      throw new Error("analyzer exploded")
    }

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: "graph.json" },
      deps: { analyzer, now: () => new Date(FIXED_TIMESTAMP), gitHash: () => "hash" },
    })

    //#then
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected INDEX_FAILED failure")
    expect(result.error.code).toBe("INDEX_FAILED")
    expect(result.error.message).toContain("analyzer exploded")
    expect(existsSync(join(root, "graph.json"))).toBe(false)
  })

  test("returns INDEX_FAILED when the graph cannot be persisted", async () => {
    //#given
    const root = createRoot("persist-failure", { "src/a.ts": "export const a = 1\n" })
    const analyzer: CodeGraphAnalyzer = async (files) => ({
      files: files.map((file) => analyzedOk(file.path, "typescript", emptyAnalysis())),
      skippedLanguages: [],
    })

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: "src/a.ts/graph.json" },
      deps: { analyzer, now: () => new Date(FIXED_TIMESTAMP), gitHash: () => "hash" },
    })

    //#then
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected INDEX_FAILED failure")
    expect(result.error.code).toBe("INDEX_FAILED")
    expect(result.error.message).toContain("Failed to persist graph")
  })
})

describe("path and root hardening", () => {
  function okAnalyzer(): CodeGraphAnalyzer {
    return async (files) => ({
      files: files.map((file) => analyzedOk(file.path, "typescript", emptyAnalysis())),
      skippedLanguages: [],
    })
  }

  test("returns relative graphPath and omits source.root from persisted metadata", async () => {
    //#given
    const root = createRoot("relative-metadata", { "src/a.ts": "export const a = 1\n" })

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: OUTPUT_PATH },
      deps: { analyzer: okAnalyzer(), now: () => new Date(FIXED_TIMESTAMP), gitHash: () => "hash" },
    })

    //#then
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error("expected successful index result")
    expect(result.graphPath).toBe(OUTPUT_PATH)
    const persistedText = readFileSync(join(root, OUTPUT_PATH), "utf8")
    expect(persistedText).not.toContain(realpathSync(root))
    const persisted = JSON.parse(persistedText) as { graph?: { source?: Record<string, unknown> } }
    expect(persisted.graph?.source).toBeDefined()
    expect(persisted.graph?.source && "root" in persisted.graph.source).toBe(false)
  })

  test("scrubs the absolute workspace root from NO_FILES messages and warnings", async () => {
    //#given
    const emptyRoot = createRoot("scrub-no-files")
    const root = createRoot("scrub-warning", {
      "src/a.ts": "export const a = 1\n",
      "src/b.ts": "export const b = 2\n",
    })
    const real = realpathSync(root)

    //#when
    const emptyResult = await indexWorkspace({
      root: emptyRoot,
      config: { outputPath: OUTPUT_PATH },
      deps: { analyzer: okAnalyzer(), now: () => new Date(FIXED_TIMESTAMP), gitHash: () => "hash" },
    })
    const result = await indexWorkspace({
      root,
      config: { outputPath: "graph.json" },
      deps: {
        analyzer: okAnalyzer(),
        readFile: (absolutePath: string) => {
          if (absolutePath.endsWith("a.ts")) throw new Error(`permission denied at ${real}/src/a.ts`)
          return readFileSync(absolutePath, "utf8")
        },
        now: () => new Date(FIXED_TIMESTAMP),
        gitHash: () => "hash",
      },
    })

    //#then
    expect(emptyResult.ok).toBe(false)
    if (emptyResult.ok) throw new Error("expected NO_FILES failure")
    expect(emptyResult.error.message).not.toContain(emptyRoot)
    expect(emptyResult.error.message).not.toContain(realpathSync(emptyRoot))
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error("expected successful index result")
    expect(result.warnings.join("\n")).not.toContain(real)
    expect(result.warnings.some((warning) => warning.includes("Failed to read src/a.ts"))).toBe(true)
  })

  test("refuses an existing package.json output before enumeration and analysis", async () => {
    //#given
    const sentinel = JSON.stringify({ name: "keep-me" })
    const root = createRoot("preflight-refusal", {
      "package.json": sentinel,
      "src/a.ts": "export const a = 1\n",
    })
    let analyzerCalled = false
    const analyzer: CodeGraphAnalyzer = async () => {
      analyzerCalled = true
      return { files: [], skippedLanguages: [] }
    }

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: "package.json" },
      deps: { analyzer, now: () => new Date(FIXED_TIMESTAMP), gitHash: () => "hash" },
    })

    //#then
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected OUTPUT_PATH_INVALID failure")
    expect(result.error.code).toBe("OUTPUT_PATH_INVALID")
    expect(result.error.message).not.toContain(realpathSync(root))
    expect(analyzerCalled).toBe(false)
    expect(readFileSync(join(root, "package.json"), "utf8")).toBe(sentinel)
  })

  test("maps a save-time write-target refusal to OUTPUT_PATH_INVALID", async () => {
    //#given
    const root = createRoot("save-refusal", { "src/a.ts": "export const a = 1\n" })
    const analyzer: CodeGraphAnalyzer = async (files) => {
      mkdirSync(join(root, "docs"), { recursive: true })
      writeFileSync(join(root, "docs/code-graph.json"), JSON.stringify({ not: "a graph" }))
      return {
        files: files.map((file) => analyzedOk(file.path, "typescript", emptyAnalysis())),
        skippedLanguages: [],
      }
    }

    //#when
    const result = await indexWorkspace({
      root,
      config: { outputPath: "docs/code-graph.json" },
      deps: { analyzer, now: () => new Date(FIXED_TIMESTAMP), gitHash: () => "hash" },
    })

    //#then
    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected OUTPUT_PATH_INVALID failure")
    expect(result.error.code).toBe("OUTPUT_PATH_INVALID")
  })
})
