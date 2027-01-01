/// <reference types="bun-types" />
import { describe, test, expect, beforeEach, afterEach } from "bun:test"
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"

import {
  CODE_GRAPH_SCHEMA_VERSION,
} from "../../../src/features/code-graph/constants"
import {
  deserializeGraph,
  loadGraph,
  resolveGraphPath,
  saveGraph,
  serializeGraph,
  type LoadGraphResult,
} from "../../../src/features/code-graph/storage"
import type { GraphEdge, GraphNode, KnowledgeGraph } from "../../../src/features/code-graph/types"

//#given — shared fixtures
const TEST_ROOT_BASE = join(tmpdir(), "opencode")
const createdRoots: string[] = []

function makeTempRoot(label: string): string {
  const root = join(TEST_ROOT_BASE, `code-graph-storage-${label}-${Date.now()}-${Math.floor(Math.random() * 1e9)}`)
  mkdirSync(root, { recursive: true })
  createdRoots.push(root)
  return root
}

function thrownErrorCode(fn: () => unknown): string | undefined {
  try {
    fn()
    return undefined
  } catch (error) {
    return (error as { code?: string }).code
  }
}

function makeNode(id: string, name: string): GraphNode {
  return {
    id,
    type: "function",
    name,
    filePath: `src/${name}.ts`,
    lineRange: [1, 10],
    summary: `Summary of ${name}`,
    tags: [],
    complexity: "simple",
  }
}

function makeEdge(source: string, target: string): GraphEdge {
  return { source, target, type: "imports", direction: "forward", weight: 1 }
}

function makeGraph(nodeCount = 2): KnowledgeGraph {
  const nodes = Array.from({ length: nodeCount }, (_, i) => makeNode(`n${i}`, `fn${i}`))
  const edges = nodeCount > 1 ? [makeEdge("n0", "n1")] : []
  return {
    version: "1.0",
    kind: "codebase",
    project: {
      name: "fixture",
      languages: ["typescript"],
      frameworks: [],
      description: "fixture project",
      analyzedAt: "2027-01-01T00:00:00.000Z",
      gitCommitHash: "0000000000000000000000000000000000000000",
    },
    nodes,
    edges,
    layers: [],
    tour: [],
  }
}

let root: string

beforeEach(() => {
  root = makeTempRoot("main")
})

afterEach(() => {
  while (createdRoots.length > 0) {
    const created = createdRoots.pop()
    if (created && existsSync(created)) rmSync(created, { recursive: true, force: true })
  }
})

describe("resolveGraphPath", () => {
  test("resolves a relative output under the project root", () => {
    //#given
    const output = ".matrixx/code-graph/knowledge-graph.json"

    //#when
    const resolved = resolveGraphPath(root, output)

    //#then
    expect(resolved).toBe(join(realpathSync(root), ".matrixx/code-graph/knowledge-graph.json"))
  })

  test("rejects absolute output paths", () => {
    //#given
    const output = "/etc/passwd"

    //#when / #then
    expect(() => resolveGraphPath(root, output)).toThrow()
  })

  test("rejects .. traversal that escapes the project root", () => {
    //#given
    const output = "../../outside.json"

    //#when / #then
    expect(() => resolveGraphPath(root, output)).toThrow()
  })

  test("allows .. traversal that stays inside the project root", () => {
    //#given
    const output = ".matrixx/../graph.json"

    //#when
    const resolved = resolveGraphPath(root, output)

    //#then
    expect(resolved).toBe(join(realpathSync(root), "graph.json"))
  })

  test("rejects output resolved to the project root itself", () => {
    //#given
    const output = "."

    //#when / #then
    expect(() => resolveGraphPath(root, output)).toThrow()
  })

  test("rejects a symlink inside the root pointing outside it", () => {
    //#given
    const outside = makeTempRoot("outside")
    const link = join(root, "link")
    symlinkSync(outside, link)
    const output = "link/graph.json"

    //#when / #then
    expect(() => resolveGraphPath(root, output)).toThrow()
  })

  test("accepts a directory name starting with two dots inside the root", () => {
    //#given
    const output = "..cache/graph.json"

    //#when
    const resolved = resolveGraphPath(root, output)

    //#then
    expect(resolved).toBe(join(realpathSync(root), "..cache/graph.json"))
  })

  test("rejects output targeting the .git directory", () => {
    //#given
    const output = ".git/config"

    //#when
    const code = thrownErrorCode(() => resolveGraphPath(root, output))

    //#then
    expect(code).toBe("OUTPUT_PATH_INVALID")
  })
})

describe("serializeGraph", () => {
  test("emits JSON with the current schema version", () => {
    //#given
    const graph = makeGraph()

    //#when
    const text = serializeGraph(graph)

    //#then
    const parsed = JSON.parse(text) as { schemaVersion: number; lastAnalyzedAt: string }
    expect(parsed.schemaVersion).toBe(CODE_GRAPH_SCHEMA_VERSION)
    expect(typeof parsed.lastAnalyzedAt).toBe("string")
  })
})

describe("deserializeGraph", () => {
  test("round-trips a serialized document", () => {
    //#given
    const graph = makeGraph()
    const text = serializeGraph(graph, "2027-01-01T00:00:00.000Z")

    //#when
    const doc = deserializeGraph(text)

    //#then
    expect(doc.schemaVersion).toBe(1)
    expect(doc.lastAnalyzedAt).toBe("2027-01-01T00:00:00.000Z")
    expect(doc.graph.nodes).toHaveLength(2)
    expect(doc.graph.edges).toHaveLength(1)
    expect(doc.graph.nodes[0]?.id).toBe("n0")
    expect(doc.graph.edges[0]?.target).toBe("n1")
  })

  test("throws a typed GRAPH_CORRUPT error on invalid JSON", () => {
    //#given
    const text = "{ not json"

    //#when / #then
    try {
      deserializeGraph(text)
      throw new Error("expected deserializeGraph to throw")
    } catch (error) {
      expect((error as { name?: string }).name).toBe("CodeGraphStorageError")
      expect((error as { code?: string }).code).toBe("GRAPH_CORRUPT")
    }
  })

  test("throws GRAPH_CORRUPT when the schema version mismatches", () => {
    //#given
    const text = JSON.stringify({ schemaVersion: 999, lastAnalyzedAt: "2027-01-01T00:00:00.000Z", graph: {} })

    //#when / #then
    expect(() => deserializeGraph(text)).toThrow()
    try {
      deserializeGraph(text)
      throw new Error("expected deserializeGraph to throw")
    } catch (error) {
      expect((error as { code?: string }).code).toBe("GRAPH_CORRUPT")
    }
  })

  test("throws GRAPH_CORRUPT when nodes or edges are not arrays", () => {
    //#given
    const text = JSON.stringify({
      schemaVersion: 1,
      lastAnalyzedAt: "2027-01-01T00:00:00.000Z",
      graph: { nodes: "nope", edges: null },
    })

    //#when / #then
    expect(() => deserializeGraph(text)).toThrow()
  })

  test("throws GRAPH_CORRUPT when layers or project are missing", () => {
    //#given
    const base = { schemaVersion: 1, lastAnalyzedAt: "2027-01-01T00:00:00.000Z" }
    const missingLayers = JSON.stringify({ ...base, graph: { project: { name: "x" }, nodes: [], edges: [] } })
    const missingProject = JSON.stringify({ ...base, graph: { layers: [], nodes: [], edges: [] } })

    //#when
    const layersCode = thrownErrorCode(() => deserializeGraph(missingLayers))
    const projectCode = thrownErrorCode(() => deserializeGraph(missingProject))

    //#then
    expect(layersCode).toBe("GRAPH_CORRUPT")
    expect(projectCode).toBe("GRAPH_CORRUPT")
  })
})

describe("saveGraph + loadGraph roundtrip", () => {
  test("save then load returns the same graph", () => {
    //#given
    const graph = makeGraph(3)
    const output = ".matrixx/code-graph/knowledge-graph.json"

    //#when
    const saved = saveGraph(root, output, graph, "2027-01-01T00:00:00.000Z")
    const loaded = loadGraph(root, output)

    //#then
    expect(saved.ok).toBe(true)
    expect(loaded.status).toBe("loaded")
    if (loaded.status === "loaded") {
      expect(loaded.schemaVersion).toBe(CODE_GRAPH_SCHEMA_VERSION)
      expect(loaded.lastAnalyzedAt).toBe("2027-01-01T00:00:00.000Z")
      expect(loaded.graph.nodes).toHaveLength(3)
      expect(loaded.graph.edges).toHaveLength(1)
    }
  })

  test("save creates the parent directory when missing", () => {
    //#given
    const output = "deep/nested/dir/graph.json"
    const graph = makeGraph()

    //#when
    const saved = saveGraph(root, output, graph)

    //#then
    expect(saved.ok).toBe(true)
    expect(existsSync(join(root, output))).toBe(true)
  })

  test("save leaves no tmp files behind and replaces prior bytes atomically", () => {
    //#given
    const output = ".matrixx/code-graph/knowledge-graph.json"
    saveGraph(root, output, makeGraph())
    const filePath = join(root, output)
    const firstBytes = readFileSync(filePath, "utf8")

    //#when
    saveGraph(root, output, makeGraph(5))
    const entries = readdirSync(join(root, ".matrixx/code-graph"))

    //#then
    expect(entries.filter((name) => name.includes(".tmp"))).toEqual([])
    const secondText = readFileSync(filePath, "utf8")
    expect(secondText).not.toBe(firstBytes)
    const doc = deserializeGraph(secondText)
    expect(doc.graph.nodes).toHaveLength(5)
  })

  test("loadGraph returns missing status for a nonexistent graph", () => {
    //#given
    const output = ".matrixx/code-graph/knowledge-graph.json"

    //#when
    const loaded = loadGraph(root, output)

    //#then
    expect(loaded.status).toBe("missing")
    expect((loaded as { path?: string }).path).toContain("knowledge-graph.json")
  })

  test("loadGraph returns corrupt status for invalid JSON without throwing", () => {
    //#given
    const output = ".matrixx/code-graph/knowledge-graph.json"
    const dir = join(root, ".matrixx/code-graph")
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, "knowledge-graph.json"), "{ corrupt")

    //#when
    const loaded = loadGraph(root, output)

    //#then
    expect(loaded.status).toBe("corrupt")
    if (loaded.status === "corrupt") {
      expect(loaded.error.code).toBe("GRAPH_CORRUPT")
      expect(typeof loaded.error.message).toBe("string")
    }
  })

  test("loadGraph classifies a graph missing layers as GRAPH_CORRUPT", () => {
    //#given
    const output = ".matrixx/code-graph/knowledge-graph.json"
    const dir = join(root, ".matrixx/code-graph")
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, "knowledge-graph.json"),
      JSON.stringify({
        schemaVersion: 1,
        lastAnalyzedAt: "2027-01-01T00:00:00.000Z",
        graph: { project: {}, nodes: [], edges: [] },
      }),
    )

    //#when
    const loaded = loadGraph(root, output)

    //#then
    expect(loaded.status).toBe("corrupt")
    if (loaded.status === "corrupt") {
      expect(loaded.error.code).toBe("GRAPH_CORRUPT")
    }
  })

  test("loadGraph returns invalid-path status for an escaping output", () => {
    //#given
    const output = "../../escape.json"

    //#when
    const loaded: LoadGraphResult = loadGraph(root, output)

    //#then
    expect(loaded.status).toBe("invalid-path")
    if (loaded.status === "invalid-path") {
      expect(loaded.error.code).toBe("OUTPUT_PATH_INVALID")
    }
  })

  test("loadGraph returns invalid-path status for an absolute output", () => {
    //#given
    const output = "/etc/passwd"

    //#when
    const loaded = loadGraph(root, output)

    //#then
    expect(loaded.status).toBe("invalid-path")
  })
})
