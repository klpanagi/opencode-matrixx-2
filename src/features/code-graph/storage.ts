import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { atomicWriteDetailed } from "../mission-state/atomic-write"
import { CODE_GRAPH_SCHEMA_VERSION } from "./constants"
import { describeError } from "./errors"
import type { CodeGraphError, CodeGraphErrorCode } from "./types"
import type { KnowledgeGraph } from "./vendor/types"

export interface StoredCodeGraph {
  schemaVersion: number
  lastAnalyzedAt: string
  graph: KnowledgeGraph
}

export type LoadGraphResult =
  | { status: "loaded"; path: string; schemaVersion: number; lastAnalyzedAt: string; graph: KnowledgeGraph }
  | { status: "missing"; path: string }
  | { status: "corrupt"; path: string; error: CodeGraphError }
  | { status: "invalid-path"; path: string; error: CodeGraphError }

export type SaveGraphResult = { ok: true; path: string } | { ok: false; path: string; reason: string }

export class CodeGraphStorageError extends Error {
  code: CodeGraphErrorCode
  path?: string

  constructor(code: CodeGraphErrorCode, message: string, path?: string) {
    super(`[code-graph] ${code}: ${message}${path ? ` (path=${path})` : ""}`)
    this.name = "CodeGraphStorageError"
    this.code = code
    this.path = path
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function realRoot(root: string): string {
  return realpathSync(resolve(root))
}

function deepestExistingLexicalPath(target: string): string {
  let current = target
  let parent = dirname(current)
  while (current !== parent && !existsSync(current)) {
    current = parent
    parent = dirname(current)
  }
  return current
}

function assertInsideRoot(rootReal: string, candidate: string, output: string): void {
  const rel = relative(rootReal, candidate)
  if (rel === "") {
    throw new CodeGraphStorageError(
      "OUTPUT_PATH_INVALID",
      "output path must be a file, not the project root itself",
      candidate,
    )
  }
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new CodeGraphStorageError(
      "OUTPUT_PATH_INVALID",
      `output path escapes the project root: ${output}`,
      candidate,
    )
  }
}

function assertNotReservedTarget(output: string): void {
  const segments = output.split(/[\\/]+/).filter((segment) => segment.length > 0 && segment !== ".")
  if (segments.includes(".git")) {
    throw new CodeGraphStorageError("OUTPUT_PATH_INVALID", "output path must not target .git", output)
  }
}

export function resolveGraphPath(root: string, output: string): string {
  if (typeof output !== "string" || output.trim() === "") {
    throw new CodeGraphStorageError("OUTPUT_PATH_INVALID", "output path is empty")
  }
  if (isAbsolute(output)) {
    throw new CodeGraphStorageError("OUTPUT_PATH_INVALID", "output path must be relative to the project root", output)
  }
  assertNotReservedTarget(output)
  let rootReal: string
  try {
    rootReal = realRoot(root)
  } catch (error) {
    throw new CodeGraphStorageError("OUTPUT_PATH_INVALID", `project root is not resolvable: ${describeError(error)}`)
  }
  const resolved = resolve(rootReal, output)
  const existingLexical = deepestExistingLexicalPath(resolved)
  const existingReal = realpathSync(existingLexical)
  const lexicalRemainder = relative(existingLexical, resolved)
  const realCandidate = lexicalRemainder === "" ? existingReal : join(existingReal, lexicalRemainder)
  assertInsideRoot(rootReal, realCandidate, output)
  return realCandidate
}

export function serializeGraph(graph: KnowledgeGraph, lastAnalyzedAt?: string): string {
  const document: StoredCodeGraph = {
    schemaVersion: CODE_GRAPH_SCHEMA_VERSION,
    lastAnalyzedAt: lastAnalyzedAt ?? new Date().toISOString(),
    graph,
  }
  return JSON.stringify(document, null, 2)
}

function corrupt(message: string): CodeGraphStorageError {
  return new CodeGraphStorageError("GRAPH_CORRUPT", message)
}

function toKnowledgeGraph(raw: Record<string, unknown>): KnowledgeGraph {
  const nodes = raw.nodes
  const edges = raw.edges
  const layers = raw.layers
  const project = raw.project
  if (!Array.isArray(nodes) || !Array.isArray(edges)) {
    throw corrupt("graph nodes and edges must be arrays")
  }
  if (!isRecord(project)) {
    throw corrupt("graph project must be an object")
  }
  if (!Array.isArray(layers)) {
    throw corrupt("graph layers must be an array")
  }
  if (raw.tour !== undefined && !Array.isArray(raw.tour)) {
    throw corrupt("graph tour must be an array")
  }
  for (const node of nodes) {
    if (!isRecord(node)) throw corrupt("graph node is not an object")
  }
  for (const edge of edges) {
    if (!isRecord(edge)) throw corrupt("graph edge is not an object")
  }
  return raw as unknown as KnowledgeGraph
}

export function deserializeGraph(text: string): StoredCodeGraph {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw corrupt(`invalid JSON: ${describeError(error)}`)
  }
  if (!isRecord(raw)) throw corrupt("document is not a JSON object")
  const { schemaVersion, lastAnalyzedAt, graph } = raw
  if (schemaVersion !== CODE_GRAPH_SCHEMA_VERSION) {
    throw corrupt(`unsupported schemaVersion: ${String(schemaVersion)} (expected ${CODE_GRAPH_SCHEMA_VERSION})`)
  }
  if (typeof lastAnalyzedAt !== "string" || lastAnalyzedAt === "") {
    throw corrupt("lastAnalyzedAt must be a non-empty string")
  }
  if (!isRecord(graph)) throw corrupt("graph is not an object")
  return { schemaVersion, lastAnalyzedAt, graph: toKnowledgeGraph(graph) }
}

export function saveGraph(
  root: string,
  output: string,
  graph: KnowledgeGraph,
  lastAnalyzedAt?: string,
): SaveGraphResult {
  let filePath: string
  try {
    filePath = resolveGraphPath(root, output)
  } catch (error) {
    return {
      ok: false,
      path: output,
      reason: error instanceof CodeGraphStorageError ? error.message : describeError(error),
    }
  }
  try {
    mkdirSync(dirname(filePath), { recursive: true })
  } catch (error) {
    return { ok: false, path: filePath, reason: describeError(error) }
  }
  const result = atomicWriteDetailed(filePath, serializeGraph(graph, lastAnalyzedAt))
  return result.ok ? { ok: true, path: filePath } : { ok: false, path: filePath, reason: result.reason }
}

export function loadGraph(root: string, output: string): LoadGraphResult {
  let filePath: string
  try {
    filePath = resolveGraphPath(root, output)
  } catch (error) {
    return {
      status: "invalid-path",
      path: output,
      error:
        error instanceof CodeGraphStorageError
          ? { code: error.code, message: error.message }
          : { code: "OUTPUT_PATH_INVALID", message: describeError(error) },
    }
  }
  if (!existsSync(filePath)) {
    return { status: "missing", path: filePath }
  }
  let text: string
  try {
    text = readFileSync(filePath, "utf8")
  } catch (error) {
    return {
      status: "corrupt",
      path: filePath,
      error: { code: "GRAPH_CORRUPT", message: `unreadable graph file: ${describeError(error)}` },
    }
  }
  try {
    const doc = deserializeGraph(text)
    return {
      status: "loaded",
      path: filePath,
      schemaVersion: doc.schemaVersion,
      lastAnalyzedAt: doc.lastAnalyzedAt,
      graph: doc.graph,
    }
  } catch (error) {
    return {
      status: "corrupt",
      path: filePath,
      error:
        error instanceof CodeGraphStorageError
          ? { code: error.code, message: error.message }
          : { code: "GRAPH_CORRUPT", message: describeError(error) },
    }
  }
}
