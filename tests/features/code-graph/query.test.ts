/// <reference types="bun-types" />
import { describe, test, expect, afterEach } from "bun:test"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"

import {
  CODE_GRAPH_DEFAULT_SEARCH_LIMIT,
  CODE_GRAPH_MAX_SEARCH_LIMIT,
} from "../../../src/features/code-graph/constants"
import {
  CODE_GRAPH_SNIPPET_MAX_LENGTH,
  graphStatus,
  searchGraph,
} from "../../../src/features/code-graph/query"
import { deserializeGraph, type StoredCodeGraph } from "../../../src/features/code-graph/storage"

const FIXTURE_DIR = join(import.meta.dir, "..", "..", "fixtures", "code-graph")
const FIXTURE_OUTPUT = "fixture-graph.json"
const fixtureConfig = { outputPath: FIXTURE_OUTPUT }
const TEST_ROOT_BASE = join(tmpdir(), "opencode")

let tempRoot: string | undefined

function makeTempRoot(label: string): string {
  const root = join(TEST_ROOT_BASE, `code-graph-query-${label}-${Date.now()}-${Math.floor(Math.random() * 1e9)}`)
  mkdirSync(root, { recursive: true })
  return root
}

function readFixtureDocument(): StoredCodeGraph {
  return deserializeGraph(readFileSync(join(FIXTURE_DIR, FIXTURE_OUTPUT), "utf8"))
}

afterEach(() => {
  if (tempRoot && existsSync(tempRoot)) {
    rmSync(tempRoot, { recursive: true, force: true })
  }
  tempRoot = undefined
})

describe("searchGraph", () => {
  test("ranks an exact symbol match ahead of partial matches", () => {
    //#given
    const query = "loginService"

    //#when
    const result = searchGraph({ root: FIXTURE_DIR, config: fixtureConfig, query })

    //#then
    expect(result.error).toBeUndefined()
    expect(result.query).toBe(query)
    expect(result.hits.length).toBeGreaterThan(1)
    expect(result.hits[0]?.name).toBe("loginService")
    expect(result.hits[0]?.score).toBe(0)
    expect(result.hits.slice(1).every((hit) => hit.score > 0)).toBe(true)
  })

  test("narrows hits with the optional path filter", () => {
    //#given
    const query = "login"

    //#when
    const unfiltered = searchGraph({ root: FIXTURE_DIR, config: fixtureConfig, query })
    const filtered = searchGraph({ root: FIXTURE_DIR, config: fixtureConfig, query, path: "src/auth" })

    //#then
    expect(unfiltered.hits.some((hit) => hit.filePath?.startsWith("src/billing/"))).toBe(true)
    expect(filtered.hits.length).toBeGreaterThan(0)
    expect(filtered.hits.every((hit) => hit.filePath?.startsWith("src/auth/"))).toBe(true)
    expect(filtered.totalMatches).toBeLessThan(unfiltered.totalMatches)
    expect(filtered.totalMatches).toBe(filtered.hits.length)
  })

  test("normalizes a trailing slash on the path filter", () => {
    //#given
    const query = "login"

    //#when
    const filtered = searchGraph({ root: FIXTURE_DIR, config: fixtureConfig, query, path: "src/auth" })
    const withTrailingSlash = searchGraph({ root: FIXTURE_DIR, config: fixtureConfig, query, path: "src/auth/" })

    //#then
    expect(withTrailingSlash.totalMatches).toBe(filtered.totalMatches)
    expect(withTrailingSlash.hits.map((hit) => hit.nodeId)).toEqual(filtered.hits.map((hit) => hit.nodeId))
  })

  test("applies the default limit and clamps oversized limits to the max", () => {
    //#given
    const query = "handler"

    //#when
    const defaults = searchGraph({ root: FIXTURE_DIR, config: fixtureConfig, query })
    const clamped = searchGraph({ root: FIXTURE_DIR, config: fixtureConfig, query, limit: 100 })
    const small = searchGraph({ root: FIXTURE_DIR, config: fixtureConfig, query, limit: 5 })

    //#then
    expect(defaults.hits.length).toBe(CODE_GRAPH_DEFAULT_SEARCH_LIMIT)
    expect(clamped.hits.length).toBe(CODE_GRAPH_MAX_SEARCH_LIMIT)
    expect(small.hits.length).toBe(5)
    expect(clamped.totalMatches).toBeGreaterThan(CODE_GRAPH_MAX_SEARCH_LIMIT)
    expect(clamped.totalMatches).toBe(defaults.totalMatches)
  })

  test("returns compact hits with a bounded snippet instead of raw node fields", () => {
    //#given
    const allowedKeys = new Set(["nodeId", "nodeType", "name", "filePath", "lineRange", "score", "snippet"])

    //#when
    const result = searchGraph({ root: FIXTURE_DIR, config: fixtureConfig, query: "verbose" })

    //#then
    const hit = result.hits[0]
    expect(hit).toBeDefined()
    expect(Object.keys(hit ?? {}).every((key) => allowedKeys.has(key))).toBe(true)
    expect("summary" in (hit ?? {})).toBe(false)
    expect("tags" in (hit ?? {})).toBe(false)
    expect(hit?.filePath).toBe("src/docs/verbose.ts")
    expect(hit?.snippet).toBeDefined()
    expect(hit?.snippet?.length ?? 0).toBeLessThanOrEqual(CODE_GRAPH_SNIPPET_MAX_LENGTH)
    expect(hit?.snippet?.endsWith("...")).toBe(true)
  })

  test("returns typed GRAPH_MISSING without throwing for a missing graph", () => {
    //#given
    const missingConfig = { outputPath: "missing-graph.json" }

    //#when
    const result = searchGraph({ root: FIXTURE_DIR, config: missingConfig, query: "login" })

    //#then
    expect(result.error?.code).toBe("GRAPH_MISSING")
    expect(result.hits).toEqual([])
    expect(result.totalMatches).toBe(0)
    expect(result.outputPath).toContain("missing-graph.json")
  })

  test("returns typed GRAPH_CORRUPT without throwing when the graph is corrupt", () => {
    //#given
    tempRoot = makeTempRoot("corrupt")
    const output = ".matrixx/code-graph/knowledge-graph.json"
    mkdirSync(join(tempRoot, ".matrixx/code-graph"), { recursive: true })
    writeFileSync(join(tempRoot, output), "{ not json")

    //#when
    const result = searchGraph({ root: tempRoot, config: { outputPath: output }, query: "login" })

    //#then
    expect(result.error?.code).toBe("GRAPH_CORRUPT")
    expect(result.hits).toEqual([])
    expect(result.totalMatches).toBe(0)
  })

  test("rejects an empty query", () => {
    //#given
    const blankQuery = "   "

    //#when
    const run = () => searchGraph({ root: FIXTURE_DIR, config: fixtureConfig, query: blankQuery })

    //#then
    expect(run).toThrow(/query/i)
  })
})

describe("graphStatus", () => {
  test("reports existence, counts, version and last analysis timestamp for the fixture graph", () => {
    //#given
    const document = readFixtureDocument()
    const expectedFiles = new Set(
      document.graph.nodes
        .map((node) => node.filePath)
        .filter((filePath): filePath is string => typeof filePath === "string"),
    ).size

    //#when
    const status = graphStatus({ root: FIXTURE_DIR, config: fixtureConfig })

    //#then
    expect(status.exists).toBe(true)
    expect(status.error).toBeUndefined()
    expect(status.outputPath).toContain(FIXTURE_OUTPUT)
    expect(status.schemaVersion).toBe(document.schemaVersion)
    expect(status.lastAnalyzedAt).toBe(document.lastAnalyzedAt)
    expect(status.nodeCount).toBe(document.graph.nodes.length)
    expect(status.edgeCount).toBe(document.graph.edges.length)
    expect(status.indexedFiles).toBe(expectedFiles)
    expect(status.languages).toEqual(["typescript", "tsx"])
  })

  test("reports exists false with typed GRAPH_MISSING for a missing graph", () => {
    //#given
    const missingConfig = { outputPath: "missing-graph.json" }

    //#when
    const status = graphStatus({ root: FIXTURE_DIR, config: missingConfig })

    //#then
    expect(status.exists).toBe(false)
    expect(status.error?.code).toBe("GRAPH_MISSING")
    expect(status.outputPath).toContain("missing-graph.json")
    expect(status.nodeCount).toBeUndefined()
  })

  test("reports exists false with typed GRAPH_CORRUPT when the graph is corrupt", () => {
    //#given
    tempRoot = makeTempRoot("status-corrupt")
    const output = ".matrixx/code-graph/knowledge-graph.json"
    mkdirSync(join(tempRoot, ".matrixx/code-graph"), { recursive: true })
    writeFileSync(join(tempRoot, output), "{ not json")

    //#when
    const status = graphStatus({ root: tempRoot, config: { outputPath: output } })

    //#then
    expect(status.exists).toBe(false)
    expect(status.error?.code).toBe("GRAPH_CORRUPT")
    expect(status.outputPath).toContain("knowledge-graph.json")
  })
})

describe("path and corrupt hardening", () => {
  function writeMalformedFixture(root: string, output: string): void {
    const raw = JSON.parse(JSON.stringify(readFixtureDocument())) as {
      schemaVersion: number
      lastAnalyzedAt: string
      graph: { nodes: Array<Record<string, unknown>> }
    }
    raw.graph.nodes[0].tags = "x"
    const dir = dirname(join(root, output))
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(root, output), JSON.stringify(raw))
  }

  test("returns relative outputPath for loaded fixture graphs", () => {
    //#given / #when
    const search = searchGraph({ root: FIXTURE_DIR, config: fixtureConfig, query: "login" })
    const status = graphStatus({ root: FIXTURE_DIR, config: fixtureConfig })

    //#then
    expect(search.outputPath).toBe(FIXTURE_OUTPUT)
    expect(status.outputPath).toBe(FIXTURE_OUTPUT)
  })

  test("GRAPH_MISSING uses a relative path and scrubs the workspace root from messages", () => {
    //#given
    const missingConfig = { outputPath: "missing-graph.json" }

    //#when
    const search = searchGraph({ root: FIXTURE_DIR, config: missingConfig, query: "login" })
    const status = graphStatus({ root: FIXTURE_DIR, config: missingConfig })

    //#then
    expect(search.outputPath).toBe("missing-graph.json")
    expect(status.outputPath).toBe("missing-graph.json")
    expect(search.error?.message).not.toContain(FIXTURE_DIR)
    expect(status.error?.message).not.toContain(FIXTURE_DIR)
  })

  test("returns relative outputPath for corrupt graphs", () => {
    //#given
    tempRoot = makeTempRoot("corrupt-relative")
    const output = ".matrixx/code-graph/knowledge-graph.json"
    mkdirSync(join(tempRoot, ".matrixx/code-graph"), { recursive: true })
    writeFileSync(join(tempRoot, output), "{ not json")

    //#when
    const search = searchGraph({ root: tempRoot, config: { outputPath: output }, query: "login" })
    const status = graphStatus({ root: tempRoot, config: { outputPath: output } })

    //#then
    expect(search.outputPath).toBe(output)
    expect(status.outputPath).toBe(output)
  })

  test("returns typed GRAPH_CORRUPT for a schema-invalid graph without throwing", () => {
    //#given
    tempRoot = makeTempRoot("malformed")
    const output = ".matrixx/code-graph/knowledge-graph.json"
    writeMalformedFixture(tempRoot, output)
    let search: ReturnType<typeof searchGraph> | undefined
    let status: ReturnType<typeof graphStatus> | undefined

    //#when
    expect(() => {
      search = searchGraph({ root: tempRoot!, config: { outputPath: output }, query: "login" })
      status = graphStatus({ root: tempRoot!, config: { outputPath: output } })
    }).not.toThrow()

    //#then
    expect(search?.error?.code).toBe("GRAPH_CORRUPT")
    expect(search?.hits).toEqual([])
    expect(status?.exists).toBe(false)
    expect(status?.error?.code).toBe("GRAPH_CORRUPT")
  })
})

describe("invalid path scrubbing", () => {
  test("search and status do not leak root or parent for escaping outputs", () => {
    //#given
    tempRoot = makeTempRoot("escape-output")
    const parent = dirname(tempRoot)
    const config = { outputPath: "../outside.json" }

    //#when
    const search = searchGraph({ root: tempRoot, config, query: "login" })
    const status = graphStatus({ root: tempRoot, config })

    //#then
    for (const error of [search.error, status.error]) {
      expect(error?.code).toBe("OUTPUT_PATH_INVALID")
      expect(error?.message).not.toContain(tempRoot)
      expect(error?.message).not.toContain(parent)
    }
  })
})
