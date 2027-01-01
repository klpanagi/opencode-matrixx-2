import type { GraphEdge, GraphNode, KnowledgeGraph } from "./vendor/types"

export type CodeGraphLanguage =
  | "typescript"
  | "tsx"
  | "javascript"
  | "jsx"
  | "python"
  | "go"
  | "rust"
  | "java"

export interface CodeGraphConfig {
  enabled: boolean
  languages?: CodeGraphLanguage[]
  maxFiles: number
  outputPath: string
}

export const CODE_GRAPH_ERROR_CODES = [
  "GRAPH_MISSING",
  "OUTPUT_PATH_INVALID",
  "NO_FILES",
  "GRAPH_CORRUPT",
  "INDEX_FAILED",
] as const
export type CodeGraphErrorCode = (typeof CODE_GRAPH_ERROR_CODES)[number]

export interface CodeGraphError {
  code: CodeGraphErrorCode
  message: string
}

export interface SkippedLanguageReport {
  language: string
  reason: string
  files: number
}

export interface CodeGraphSourceMetadata {
  root: string
  schemaVersion: number
  timestamp: string
  filesIndexed: number
  skippedLanguages: SkippedLanguageReport[]
  truncated: boolean
  warnings: string[]
}

export type IndexedKnowledgeGraph = KnowledgeGraph & {
  source?: CodeGraphSourceMetadata
}

export interface CodeGraphIndexSummary {
  graphPath: string
  filesIndexed: number
  filesSkipped: number
  nodes: number
  edges: number
  languages: string[]
  skippedLanguages: SkippedLanguageReport[]
  truncated: boolean
  durationMs: number
  warnings: string[]
}

export interface CodeGraphIndexFailure {
  ok: false
  error: CodeGraphError
  durationMs: number
  warnings: string[]
}

export type CodeGraphIndexResult = ({ ok: true } & CodeGraphIndexSummary) | CodeGraphIndexFailure

export interface CodeGraphSearchHit {
  nodeId: string
  nodeType: GraphNode["type"]
  name: string
  filePath?: string
  lineRange?: [number, number]
  score: number
  snippet?: string
}

export interface CodeGraphSearchResult {
  query: string
  hits: CodeGraphSearchHit[]
  totalMatches: number
  outputPath?: string
  error?: CodeGraphError
}

export interface CodeGraphStatusResult {
  exists: boolean
  outputPath: string
  schemaVersion?: number
  lastAnalyzedAt?: string
  nodeCount?: number
  edgeCount?: number
  indexedFiles?: number
  languages?: string[]
  error?: CodeGraphError
}

export type { GraphEdge, GraphNode }
