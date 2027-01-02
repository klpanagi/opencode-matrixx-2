import { CODE_GRAPH_DEFAULT_SEARCH_LIMIT, CODE_GRAPH_MAX_SEARCH_LIMIT } from "./constants"
import { scrubRoot, toToolRelativePath } from "./paths"
import { type LoadGraphResult, loadGraph } from "./storage"
import type {
  CodeGraphConfig,
  CodeGraphError,
  CodeGraphSearchHit,
  CodeGraphSearchResult,
  CodeGraphStatusResult,
  GraphNode,
} from "./types"
import { GraphIndex } from "./vendor/graph-index"
import type { SearchResult } from "./vendor/search"
import type { KnowledgeGraph } from "./vendor/types"

export const CODE_GRAPH_SNIPPET_MAX_LENGTH = 160

export interface SearchGraphParams {
  root: string
  config: Pick<CodeGraphConfig, "outputPath">
  query: string
  limit?: number
  path?: string
}

export interface GraphStatusParams {
  root: string
  config: Pick<CodeGraphConfig, "outputPath">
}

function clampSearchLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return CODE_GRAPH_DEFAULT_SEARCH_LIMIT
  const whole = Math.floor(limit)
  if (whole < 1) return 1
  return Math.min(whole, CODE_GRAPH_MAX_SEARCH_LIMIT)
}

function normalizeFilterPath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "")
}

function matchesFilterPath(filePath: string | undefined, normalizedPath: string): boolean {
  if (normalizedPath === "") return true
  if (filePath === undefined) return false
  const normalizedFile = normalizeFilterPath(filePath)
  return normalizedFile === normalizedPath || normalizedFile.startsWith(`${normalizedPath}/`)
}

function buildSnippet(node: GraphNode): string {
  const text = (node.summary || node.languageNotes || "").replace(/\s+/g, " ").trim()
  if (text.length <= CODE_GRAPH_SNIPPET_MAX_LENGTH) return text
  return `${text.slice(0, CODE_GRAPH_SNIPPET_MAX_LENGTH - 3).trimEnd()}...`
}

function loadFailure(
  root: string,
  loaded: Exclude<LoadGraphResult, { status: "loaded" }>,
): { outputPath: string; error: CodeGraphError } {
  const outputPath = toToolRelativePath(root, loaded.path)
  if (loaded.status === "missing") {
    return {
      outputPath,
      error: { code: "GRAPH_MISSING", message: `no code graph found at ${outputPath}` },
    }
  }
  return {
    outputPath,
    error: { code: loaded.error.code, message: scrubRoot(loaded.error.message, root) },
  }
}

function toSearchHit(node: GraphNode, score: number): CodeGraphSearchHit {
  return {
    nodeId: node.id,
    nodeType: node.type,
    name: node.name,
    filePath: node.filePath,
    lineRange: node.lineRange,
    score,
    snippet: buildSnippet(node),
  }
}

function countIndexedFiles(graph: KnowledgeGraph): number {
  const files = new Set<string>()
  for (const node of graph.nodes) {
    if (node.filePath) files.add(node.filePath)
  }
  return files.size
}

export function searchGraph(params: SearchGraphParams): CodeGraphSearchResult {
  const query = typeof params.query === "string" ? params.query.trim() : ""
  if (query === "") {
    throw new RangeError("search query must be a non-empty string")
  }
  const loaded = loadGraph(params.root, params.config.outputPath)
  if (loaded.status !== "loaded") {
    const failure = loadFailure(params.root, loaded)
    return {
      query,
      hits: [],
      totalMatches: 0,
      outputPath: failure.outputPath,
      error: failure.error,
    }
  }
  const limit = clampSearchLimit(params.limit)
  const filterPath = normalizeFilterPath(params.path ?? "")
  const graphIndex = new GraphIndex(loaded.graph)
  const results = graphIndex.searchEngine.search(query, { limit: loaded.graph.nodes.length })
  const matched: Array<{ result: SearchResult; node: GraphNode }> = []
  for (const result of results) {
    const node = graphIndex.nodes.get(result.nodeId)
    if (!node) continue
    if (!matchesFilterPath(node.filePath, filterPath)) continue
    matched.push({ result, node })
  }
  return {
    query,
    hits: matched.slice(0, limit).map(({ result, node }) => toSearchHit(node, result.score)),
    totalMatches: matched.length,
    outputPath: toToolRelativePath(params.root, loaded.path),
  }
}

export function graphStatus(params: GraphStatusParams): CodeGraphStatusResult {
  const loaded = loadGraph(params.root, params.config.outputPath)
  if (loaded.status === "loaded") {
    const projectLanguages = loaded.graph.project?.languages
    return {
      exists: true,
      outputPath: toToolRelativePath(params.root, loaded.path),
      schemaVersion: loaded.schemaVersion,
      lastAnalyzedAt: loaded.lastAnalyzedAt,
      nodeCount: loaded.graph.nodes.length,
      edgeCount: loaded.graph.edges.length,
      indexedFiles: countIndexedFiles(loaded.graph),
      languages: Array.isArray(projectLanguages) ? [...projectLanguages] : [],
    }
  }
  const failure = loadFailure(params.root, loaded)
  return {
    exists: false,
    outputPath: failure.outputPath,
    error: failure.error,
  }
}
