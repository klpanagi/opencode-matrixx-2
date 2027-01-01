/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"

import { indexWorkspace } from "../../../src/features/code-graph/indexer"
import { analyzeFiles } from "../../../src/features/code-graph/parser"
import { graphStatus, searchGraph } from "../../../src/features/code-graph/query"
import { loadGraph } from "../../../src/features/code-graph/storage"

const FIXTURE_ROOT = "/tmp/opencode"
const FIXTURE_REPO = join(import.meta.dir, "..", "..", "fixtures", "code-graph", "repo")
const OUTPUT_PATH = ".matrixx/code-graph/knowledge-graph.json"
const config = { outputPath: OUTPUT_PATH }

const createdRoots: string[] = []

function copyDirectory(source: string, destination: string): void {
  mkdirSync(destination, { recursive: true })
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const sourcePath = join(source, entry.name)
    const destinationPath = join(destination, entry.name)
    if (entry.isDirectory()) {
      copyDirectory(sourcePath, destinationPath)
      continue
    }
    if (entry.isFile()) copyFileSync(sourcePath, destinationPath)
  }
}

function listRelativeFiles(root: string, prefix = ""): string[] {
  const files: string[] = []
  for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) {
      files.push(...listRelativeFiles(root, relativePath))
      continue
    }
    files.push(relativePath)
  }
  return files.sort()
}

function createTempWorkspace(label: string): string {
  mkdirSync(FIXTURE_ROOT, { recursive: true })
  const root = mkdtempSync(join(FIXTURE_ROOT, `code-graph-wasm-${label}-`))
  createdRoots.push(root)
  const workspace = join(root, "repo")
  copyDirectory(FIXTURE_REPO, workspace)
  return workspace
}

afterEach(() => {
  while (createdRoots.length > 0) {
    const root = createdRoots.pop()
    if (root && existsSync(root)) rmSync(root, { recursive: true, force: true })
  }
})

describe("code-graph real-wasm integration", () => {
  test("indexes fixture repo with real grammars and persists known symbols", async () => {
    //#given a temp copy of the multi-language fixture repo
    const workspace = createTempWorkspace("index")

    //#when the workspace is indexed through the production wasm analyzer path
    const result = await indexWorkspace({ root: workspace, config })

    //#then known TypeScript, Python, and Go symbols land in the persisted graph
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.filesIndexed).toBe(3)
    expect(result.languages).toEqual(expect.arrayContaining(["typescript", "python", "go"]))
    expect(result.skippedLanguages).toEqual([])
    expect(result.warnings).toEqual([])
    expect(result.nodes).toBeGreaterThanOrEqual(6)
    expect(result.edges).toBeGreaterThan(0)

    const loaded = loadGraph(workspace, OUTPUT_PATH)
    expect(loaded.status).toBe("loaded")
    if (loaded.status !== "loaded") return
    const classNode = loaded.graph.nodes.find((node) => node.name === "LoginService")
    expect(classNode?.type).toBe("class")
    expect(classNode?.filePath).toBe("src/auth/login-service.ts")
    const tsFunctionNode = loaded.graph.nodes.find((node) => node.name === "createLoginService")
    expect(tsFunctionNode?.type).toBe("function")
    expect(tsFunctionNode?.filePath).toBe("src/auth/login-service.ts")
    const goNode = loaded.graph.nodes.find((node) => node.name === "StartServer")
    expect(goNode?.type).toBe("function")
    expect(goNode?.filePath).toBe("cmd/server/main.go")
    const pythonNode = loaded.graph.nodes.find((node) => node.name === "calculate_invoice_total")
    expect(pythonNode?.type).toBe("function")
    expect(pythonNode?.filePath).toBe("src/billing/invoice.py")
    expect(loaded.graph.nodes.map((node) => node.name)).toEqual(
      expect.arrayContaining(["LoginService", "createLoginService", "calculate_invoice_total", "StartServer"]),
    )
    expect(loaded.graph.edges.some((edge) => edge.type === "contains")).toBe(true)
  })

  test("searches the indexed graph and ranks the exact symbol top", async () => {
    //#given an indexed temp workspace
    const workspace = createTempWorkspace("search")
    const indexed = await indexWorkspace({ root: workspace, config })
    expect(indexed.ok).toBe(true)

    //#when searching the persisted graph for a known symbol
    const result = searchGraph({ root: workspace, config, query: "calculate_invoice_total" })

    //#then the exact symbol is the top hit
    expect(result.error).toBeUndefined()
    expect(result.hits.length).toBeGreaterThan(0)
    expect(result.hits[0]?.name).toBe("calculate_invoice_total")
    expect(result.hits[0]?.nodeType).toBe("function")
    expect(result.hits[0]?.filePath).toBe("src/billing/invoice.py")
    expect(result.hits[0]?.score).toBe(0)
  })

  test("reports graph status counts from the indexed fixture graph", async () => {
    //#given an indexed temp workspace
    const workspace = createTempWorkspace("status")
    const indexed = await indexWorkspace({ root: workspace, config })
    expect(indexed.ok).toBe(true)
    if (!indexed.ok) return

    //#when reading status from the persisted graph
    const status = graphStatus({ root: workspace, config })

    //#then counts and languages match the index result
    expect(status.exists).toBe(true)
    expect(status.error).toBeUndefined()
    expect(status.nodeCount).toBe(indexed.nodes)
    expect(status.edgeCount).toBe(indexed.edges)
    expect(status.indexedFiles).toBe(indexed.filesIndexed)
    expect(status.languages).toEqual(expect.arrayContaining(["typescript", "python", "go"]))
  })

  test("skips unmapped language files gracefully without crashing", async () => {
    //#given a workspace containing an unmapped Ruby file alongside supported sources
    const workspace = createTempWorkspace("skip")
    const rubyPath = join(workspace, "legacy", "notes.rb")
    expect(existsSync(rubyPath)).toBe(true)

    //#when indexing the workspace and analyzing the unsupported file directly
    const result = await indexWorkspace({ root: workspace, config })
    const analyzed = await analyzeFiles([
      { path: "legacy/notes.rb", content: readFileSync(rubyPath, "utf8") },
    ])

    //#then indexing succeeds without the Ruby file and analysis reports it as skipped
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.filesIndexed).toBe(3)
    expect(result.skippedLanguages).toEqual([])
    const loaded = loadGraph(workspace, OUTPUT_PATH)
    expect(loaded.status).toBe("loaded")
    if (loaded.status !== "loaded") return
    expect(loaded.graph.nodes.some((node) => node.filePath?.endsWith(".rb"))).toBe(false)

    expect(analyzed.files.length).toBe(1)
    expect(analyzed.files[0]?.ok).toBe(false)
    expect(analyzed.files[0]?.language).toBeNull()
    expect(analyzed.skippedLanguages).toEqual([
      { language: "rb", reason: "Unsupported language", files: 1 },
    ])
  })

  test("writes graph output only inside the temp workspace", async () => {
    //#given a pristine fixture repo snapshot
    const before = listRelativeFiles(FIXTURE_REPO)
    const workspace = createTempWorkspace("writes")

    //#when indexing the temp copy
    const result = await indexWorkspace({ root: workspace, config })

    //#then the fixture repo is untouched and output lives under the temp root
    expect(result.ok).toBe(true)
    expect(listRelativeFiles(FIXTURE_REPO)).toEqual(before)
    expect(existsSync(join(FIXTURE_REPO, ".matrixx", "code-graph"))).toBe(false)
    expect(existsSync(join(workspace, OUTPUT_PATH))).toBe(true)
  })
})
