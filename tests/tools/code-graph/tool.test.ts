/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { CodeGraphAnalyzer } from "../../../src/features/code-graph/indexer"
import type { IndexWorkspaceDeps } from "../../../src/features/code-graph/indexer"
import type { MatrixxContext } from "../../../src/plugin/tool/context"
import type { CodeGraphToolDeps } from "../../../src/tools/code-graph/types"
import { createCodeGraphTool } from "../../../src/tools/code-graph/tools"

const FIXTURE_ROOT = "/tmp/opencode"
const createdRoots: string[] = []

function createRoot(name: string, files: Record<string, string> = {}): string {
  mkdirSync(FIXTURE_ROOT, { recursive: true })
  const root = mkdtempSync(join(FIXTURE_ROOT, `code-graph-tool-${name}-`))
  createdRoots.push(root)
  for (const [relativePath, content] of Object.entries(files)) {
    const absolutePath = join(root, relativePath)
    mkdirSync(dirname(absolutePath), { recursive: true })
    writeFileSync(absolutePath, content, "utf8")
  }
  return root
}

afterEach(() => {
  while (createdRoots.length > 0) {
    const root = createdRoots.pop()
    if (root && existsSync(root)) rmSync(root, { recursive: true, force: true })
  }
})

interface FakeIndexParams {
  root: string
  config?: { outputPath?: string; maxFiles?: number; languages?: string[] }
  deps?: IndexWorkspaceDeps
}
interface FakeSearchParams {
  root: string
  config?: { outputPath?: string }
  query?: string
  limit?: number
  path?: string
}
interface FakeStatusParams {
  root: string
  config?: { outputPath?: string }
}

function emptyAnalysis() {
  return { functions: [], classes: [], imports: [], exports: [] }
}

function fakeContext(directory: string): MatrixxContext {
  return { directory } as unknown as MatrixxContext
}

describe("createCodeGraphTool", () => {
  test("exposes the code_graph tool definition with declared args", () => {
    //#given a project directory
    const ctx = fakeContext("/tmp/opencode")

    //#when the tool factory runs
    const tool = createCodeGraphTool(ctx)

    //#then the tool is named code_graph with a description and args schema
    expect(tool.name).toBe("code_graph")
    expect(tool.description.length).toBeGreaterThan(0)
    expect(Object.keys(tool.args).sort()).toEqual(["action", "limit", "path", "query"])
  })

  test("index delegates to indexWorkspace with ctx.directory root and resolved config", async () => {
    //#given a project root and a fake index engine capturing params
    const root = createRoot("index-fake")
    const seen: FakeIndexParams[] = []
    const deps: CodeGraphToolDeps = {
      loadConfig: () => ({ outputPath: "custom/graph.json", maxFiles: 42 }),
      engines: {
        index: async (params) => {
          seen.push(params as unknown as FakeIndexParams)
          return {
            ok: true,
            graphPath: join(root, "custom/graph.json"),
            filesIndexed: 1,
            filesSkipped: 0,
            nodes: 2,
            edges: 1,
            languages: ["typescript"],
            skippedLanguages: [],
            truncated: false,
            durationMs: 3,
            warnings: [],
          }
        },
      },
    }

    //#when the index action runs
    const output = await createCodeGraphTool(fakeContext(root), deps).execute({ action: "index" })

    //#then the engine received the root and config and the summary is returned as compact JSON
    const result = JSON.parse(output) as Record<string, unknown> & {
      ok: boolean
      nodes: number
    }
    expect(seen).toHaveLength(1)
    expect(seen[0].root).toBe(root)
    expect(seen[0].config?.outputPath).toBe("custom/graph.json")
    expect(seen[0].config?.maxFiles).toBe(42)
    expect(result.ok).toBe(true)
    expect(result.nodes).toBe(2)
    expect(output.length).toBeLessThan(16384)
  })

  test("index falls back to default config when no loadConfig is injected", async () => {
    //#given a fake index engine capturing params and no loadConfig dep
    const seen: FakeIndexParams[] = []
    const deps: CodeGraphToolDeps = {
      engines: {
        index: async (params) => {
          seen.push(params as unknown as FakeIndexParams)
          return {
            ok: true,
            graphPath: "p",
            filesIndexed: 0,
            filesSkipped: 0,
            nodes: 0,
            edges: 0,
            languages: [],
            skippedLanguages: [],
            truncated: false,
            durationMs: 0,
            warnings: [],
          }
        },
      },
    }

    //#when the index action runs
    await createCodeGraphTool(fakeContext("/tmp/opencode"), deps).execute({ action: "index" })

    //#then the default output path is used
    expect(seen[0].config?.outputPath).toBe(".matrixx/code-graph/knowledge-graph.json")
  })

  test("index with the real engine persists a graph on a temp fixture workspace", async () => {
    //#given a temp workspace with two TS files and a deterministic injected analyzer
    const root = createRoot("index-real", {
      "src/math.ts": "export function add(a: number, b: number) { return a + b }\n",
      "src/util.ts": "export class Counter { inc() {} }\n",
      "README.md": "# fixture\n",
    })
    const analyzer: CodeGraphAnalyzer = async (files) => ({
      files: files.map((file) =>
        file.path === "src/math.ts"
          ? {
              path: file.path,
              language: "typescript" as const,
              ok: true,
              analysis: {
                ...emptyAnalysis(),
                functions: [{ name: "add", lineRange: [1, 1], params: ["a", "b"] }],
                imports: [{ source: "./util", specifiers: ["Counter"], lineNumber: 1 }],
                exports: [{ name: "add", lineNumber: 1 }],
              },
            }
          : {
              path: file.path,
              language: "typescript" as const,
              ok: true,
              analysis: {
                ...emptyAnalysis(),
                classes: [{ name: "Counter", lineRange: [1, 1], methods: ["inc"], properties: [] }],
                exports: [{ name: "Counter", lineNumber: 1 }],
              },
            },
      ),
      skippedLanguages: [],
    })
    const indexDeps: IndexWorkspaceDeps = { analyzer, now: () => new Date("2027-01-01T00:00:00.000Z"), gitHash: () => "abc123" }

    //#when the index action runs against the real engine
    const output = await createCodeGraphTool(fakeContext(root), { indexDeps }).execute({ action: "index" })
    const result = JSON.parse(output) as { ok: boolean; filesIndexed: number; nodes: number; edges: number }

    //#then the graph is indexed and persisted
    expect(result.ok).toBe(true)
    expect(result.filesIndexed).toBe(2)
    expect(result.nodes).toBe(4)
    expect(result.edges).toBe(3)
    expect(existsSync(join(root, ".matrixx/code-graph/knowledge-graph.json"))).toBe(true)
  })

  test("search delegates to searchGraph with trimmed query, limit, and path filter", async () => {
    //#given a fake search engine capturing params
    const seen: FakeSearchParams[] = []
    const deps: CodeGraphToolDeps = {
      engines: {
        search: (params) => {
          seen.push(params as unknown as FakeSearchParams)
          return {
            query: String(params.query),
            hits: [
              {
                nodeId: "file:src/a.ts:fn:add",
                nodeType: "function" as const,
                name: "add",
                filePath: "src/a.ts",
                lineRange: [1, 1] as [number, number],
                score: 2.5,
                snippet: "add sums two numbers",
              },
            ],
            totalMatches: 1,
            outputPath: "g.json",
          }
        },
      },
    }

    //#when the search action runs with a padded query and filters
    const output = await createCodeGraphTool(fakeContext("/tmp/opencode"), deps).execute({
      action: "search",
      query: "  add  ",
      path: "src/",
      limit: 5,
    })
    const result = JSON.parse(output) as { hits: unknown[]; totalMatches: number }

    //#then the engine got the trimmed query and filters, and the hit is returned
    expect(seen).toHaveLength(1)
    expect(seen[0].query).toBe("add")
    expect(seen[0].limit).toBe(5)
    expect(seen[0].path).toBe("src/")
    expect(result.hits).toHaveLength(1)
    expect(result.totalMatches).toBe(1)
  })

  test("search without query returns an explicit QUERY_REQUIRED error and never calls the engine", async () => {
    //#given a fake search engine that must not be called
    let called = false
    const deps: CodeGraphToolDeps = {
      engines: {
        search: () => {
          called = true
          return { query: "", hits: [], totalMatches: 0 }
        },
      },
    }

    //#when search runs with no query (and with a whitespace-only query)
    const missing = JSON.parse(
      await createCodeGraphTool(fakeContext("/tmp/opencode"), deps).execute({ action: "search" }),
    ) as { ok: boolean; error: { code: string; message: string } }
    const blank = JSON.parse(
      await createCodeGraphTool(fakeContext("/tmp/opencode"), deps).execute({ action: "search", query: "   " }),
    ) as { ok: boolean; error: { code: string } }

    //#then both are explicit errors and the engine was never invoked
    expect(missing.ok).toBe(false)
    expect(missing.error.code).toBe("QUERY_REQUIRED")
    expect(blank.ok).toBe(false)
    expect(blank.error.code).toBe("QUERY_REQUIRED")
    expect(called).toBe(false)
  })

  test("oversized or invalid limit returns an explicit validation error, no crash", async () => {
    //#given no engine at all (must not be reached)
    const tool = createCodeGraphTool(fakeContext("/tmp/opencode"), {})

    //#when search runs with limit 30, 0, and a non-integer
    const oversize = JSON.parse(
      await tool.execute({ action: "search", query: "add", limit: 30 }),
    ) as { ok: boolean; error: { code: string } }
    const zero = JSON.parse(await tool.execute({ action: "search", query: "add", limit: 0 })) as {
      ok: boolean
      error: { code: string }
    }
    const fractional = JSON.parse(
      await tool.execute({ action: "search", query: "add", limit: 1.5 }),
    ) as { ok: boolean; error: { code: string } }

    //#then every case is an explicit validation error
    expect(oversize.ok).toBe(false)
    expect(oversize.error.code).toBe("VALIDATION")
    expect(zero.ok).toBe(false)
    expect(zero.error.code).toBe("VALIDATION")
    expect(fractional.ok).toBe(false)
    expect(fractional.error.code).toBe("VALIDATION")
  })

  test("search passes limit 25 through and bounded output stays under 16KB for 25 hits", async () => {
    //#given a fixture workspace with 30 indexed functions and a real search engine
    const files: Record<string, string> = {}
    for (let i = 0; i < 30; i += 1) {
      files[`src/mod${i}.ts`] = `export function helper${i}(x: number) { return x + ${i} }\n`
    }
    const root = createRoot("search-bounded", files)
    const analyzer: CodeGraphAnalyzer = async (fileList) => ({
      files: fileList.map((file) => {
        const name = /helper(\d+)/.exec(file.content)?.[1] ?? "unknown"
        return {
          path: file.path,
          language: "typescript" as const,
          ok: true,
          analysis: {
            ...emptyAnalysis(),
            functions: [
              {
                name: `helper${name}`,
                lineRange: [1, 1],
                params: ["x"],
                summary: `helper${name} adds ${name} to its argument and returns the numeric result for tests`,
              },
            ],
            exports: [{ name: `helper${name}`, lineNumber: 1 }],
          },
        }
      }),
      skippedLanguages: [],
    })
    const indexDeps: IndexWorkspaceDeps = { analyzer, gitHash: () => "abc123" }

    //#when search runs with limit 25 over a query matching every node
    const tool = createCodeGraphTool(fakeContext(root), { indexDeps })
    await tool.execute({ action: "index" })
    const output = await tool.execute({ action: "search", query: "helper", limit: 25 })
    const result = JSON.parse(output) as { hits: unknown[]; totalMatches: number }

    //#then at most 25 hits are returned and the JSON output is bounded
    expect(result.totalMatches).toBe(30)
    expect(result.hits).toHaveLength(25)
    expect(output.length).toBeLessThan(16384)
  })

  test("status delegates to graphStatus and returns compact status JSON", async () => {
    //#given a fake status engine capturing params
    const seen: FakeStatusParams[] = []
    const deps: CodeGraphToolDeps = {
      engines: {
        status: (params) => {
          seen.push(params as unknown as FakeStatusParams)
          return {
            exists: true,
            outputPath: "g.json",
            schemaVersion: 1,
            nodeCount: 4,
            edgeCount: 3,
            indexedFiles: 2,
            languages: ["typescript"],
          }
        },
      },
    }

    //#when the status action runs
    const output = await createCodeGraphTool(fakeContext("/tmp/opencode"), deps).execute({ action: "status" })
    const result = JSON.parse(output) as { exists: boolean; nodeCount: number }

    //#then the engine received the root and the status is returned
    expect(seen).toHaveLength(1)
    expect(seen[0].root).toBe("/tmp/opencode")
    expect(result.exists).toBe(true)
    expect(result.nodeCount).toBe(4)
  })

  test("status with the real engine reports a missing graph explicitly", async () => {
    //#given an empty temp workspace with no persisted graph
    const root = createRoot("status-missing")

    //#when the status action runs against the real engine
    const output = await createCodeGraphTool(fakeContext(root)).execute({ action: "status" })
    const result = JSON.parse(output) as { exists: boolean; error: { code: string } }

    //#then the graph is reported missing, not thrown
    expect(result.exists).toBe(false)
    expect(result.error.code).toBe("GRAPH_MISSING")
  })

  test("unknown engine failure surfaces as an explicit error result instead of crashing", async () => {
    //#given an index engine that throws
    const deps: CodeGraphToolDeps = {
      engines: {
        index: async () => {
          throw new Error("disk exploded")
        },
      },
    }

    //#when the index action runs
    const output = await createCodeGraphTool(fakeContext("/tmp/opencode"), deps).execute({ action: "index" })
    const result = JSON.parse(output) as { ok: boolean; error: { code: string; message: string } }

    //#then the failure is explicit and bounded
    expect(result.ok).toBe(false)
    expect(result.error.code).toBe("INDEX_FAILED")
    expect(result.error.message).toContain("disk exploded")
  })

  test("search errors from the engine surface without crashing", async () => {
    //#given a search engine that throws
    const deps: CodeGraphToolDeps = {
      engines: {
        search: () => {
          throw new Error("index corrupt")
        },
      },
    }

    //#when the search action runs
    const output = await createCodeGraphTool(fakeContext("/tmp/opencode"), deps).execute({
      action: "search",
      query: "add",
    })
    const result = JSON.parse(output) as { ok: boolean; error: { code: string } }

    //#then the failure is explicit
    expect(result.ok).toBe(false)
    expect(result.error.code).toBe("ENGINE_FAILED")
  })

  test("unknown action is rejected by validation", async () => {
    //#given an action outside the enum
    const tool = createCodeGraphTool(fakeContext("/tmp/opencode"), {})

    //#when an unknown action runs
    const output = await tool.execute({ action: "destroy" })
    const result = JSON.parse(output) as { ok: boolean; error: { code: string } }

    //#then the action is rejected explicitly
    expect(result.ok).toBe(false)
    expect(result.error.code).toBe("VALIDATION")
  })
})

describe("security hardening end to end", () => {
  test("real-engine index, search, and status outputs contain no absolute workspace root", async () => {
    //#given
    const root = createRoot("real-no-root", { "src/a.ts": "export function add(a: number, b: number) { return a + b }\n" })
    const real = realpathSync(root)
    const analyzer: CodeGraphAnalyzer = async (files) => ({
      files: files.map((file) => ({
        path: file.path,
        language: "typescript" as const,
        ok: true,
        analysis: {
          ...emptyAnalysis(),
          functions: [{ name: "add", lineRange: [1, 1], params: ["a", "b"] }],
          exports: [{ name: "add", lineNumber: 1 }],
        },
      })),
      skippedLanguages: [],
    })
    const tool = createCodeGraphTool(fakeContext(root), {
      indexDeps: { analyzer, now: () => new Date("2027-01-01T00:00:00.000Z"), gitHash: () => "abc123" },
    })

    //#when
    const indexOutput = await tool.execute({ action: "index" })
    const searchOutput = await tool.execute({ action: "search", query: "add" })
    const statusOutput = await tool.execute({ action: "status" })

    //#then
    for (const output of [indexOutput, searchOutput, statusOutput]) {
      expect(output).not.toContain(root)
      expect(output).not.toContain(real)
    }
    const indexResult = JSON.parse(indexOutput) as { ok: boolean; graphPath: string }
    expect(indexResult.ok).toBe(true)
    expect(indexResult.graphPath).toBe(".matrixx/code-graph/knowledge-graph.json")
    const searchResult = JSON.parse(searchOutput) as { hits: unknown[]; outputPath?: string }
    expect(searchResult.hits.length).toBeGreaterThan(0)
    expect(searchResult.outputPath).toBe(".matrixx/code-graph/knowledge-graph.json")
    const statusResult = JSON.parse(statusOutput) as { exists: boolean; outputPath?: string }
    expect(statusResult.exists).toBe(true)
    expect(statusResult.outputPath).toBe(".matrixx/code-graph/knowledge-graph.json")
  })

  test("malformed stored graph returns GRAPH_CORRUPT for search and status", async () => {
    //#given
    const root = createRoot("malformed-graph")
    const output = ".matrixx/code-graph/knowledge-graph.json"
    mkdirSync(join(root, ".matrixx/code-graph"), { recursive: true })
    writeFileSync(
      join(root, output),
      JSON.stringify({
        schemaVersion: 1,
        lastAnalyzedAt: "2027-01-01T00:00:00.000Z",
        graph: {
          version: "1.0",
          kind: "codebase",
          project: {
            name: "fixture",
            languages: ["typescript"],
            frameworks: [],
            description: "fixture",
            analyzedAt: "2027-01-01T00:00:00.000Z",
            gitCommitHash: "abc123",
          },
          nodes: [
            { id: "n0", type: "function", name: "add", summary: "add", tags: "x", complexity: "simple" },
          ],
          edges: [],
          layers: [],
          tour: [],
        },
      }),
    )
    const tool = createCodeGraphTool(fakeContext(root))

    //#when
    const searchOutput = await tool.execute({ action: "search", query: "add" })
    const statusOutput = await tool.execute({ action: "status" })

    //#then
    const searchResult = JSON.parse(searchOutput) as { error?: { code: string } }
    const statusResult = JSON.parse(statusOutput) as { error?: { code: string } }
    expect(searchResult.error?.code).toBe("GRAPH_CORRUPT")
    expect(statusResult.error?.code).toBe("GRAPH_CORRUPT")
    expect(searchResult.error?.code).not.toBe("ENGINE_FAILED")
    expect(statusResult.error?.code).not.toBe("ENGINE_FAILED")
  })

  test("index refuses an existing package.json output and preserves its bytes", async () => {
    //#given
    const sentinel = JSON.stringify({ name: "keep-me" })
    const root = createRoot("package-target", {
      "package.json": sentinel,
      "src/a.ts": "export const a = 1\n",
    })
    let analyzerCalled = false
    const analyzer: CodeGraphAnalyzer = async () => {
      analyzerCalled = true
      return { files: [], skippedLanguages: [] }
    }
    const deps: CodeGraphToolDeps = {
      loadConfig: () => ({ outputPath: "package.json", maxFiles: 100 }),
      indexDeps: { analyzer },
    }

    //#when
    const output = await createCodeGraphTool(fakeContext(root), deps).execute({ action: "index" })

    //#then
    const result = JSON.parse(output) as { ok: boolean; error?: { code: string; message: string } }
    expect(result.ok).toBe(false)
    expect(result.error?.code).toBe("OUTPUT_PATH_INVALID")
    expect(output).not.toContain(root)
    expect(output).not.toContain(realpathSync(root))
    expect(analyzerCalled).toBe(false)
    expect(readFileSync(join(root, "package.json"), "utf8")).toBe(sentinel)
  })
})

describe("error scrubbing", () => {
  test("catch-block errors scrub the absolute workspace root across actions", async () => {
    //#given
    const root = createRoot("catch-scrub")
    const real = realpathSync(root)
    const boom = () => {
      throw new Error(`disk failed at ${real}/.matrixx/code-graph.json`)
    }

    //#when
    const indexOutput = await createCodeGraphTool(fakeContext(root), { engines: { index: async () => boom() } }).execute({
      action: "index",
    })
    const searchOutput = await createCodeGraphTool(fakeContext(root), { engines: { search: boom } }).execute({
      action: "search",
      query: "add",
    })
    const statusOutput = await createCodeGraphTool(fakeContext(root), { engines: { status: boom } }).execute({
      action: "status",
    })

    //#then
    for (const output of [indexOutput, searchOutput, statusOutput]) {
      expect(output).not.toContain(root)
      expect(output).not.toContain(real)
    }
    expect(JSON.parse(indexOutput).error.code).toBe("INDEX_FAILED")
    expect(JSON.parse(searchOutput).error.code).toBe("ENGINE_FAILED")
    expect(JSON.parse(statusOutput).error.code).toBe("ENGINE_FAILED")
  })
})
