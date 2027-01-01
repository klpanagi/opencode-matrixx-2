import type { GraphEdge, GraphNode } from "./vendor/types"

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

export const CODE_GRAPH_ERROR_CODES = ["GRAPH_MISSING", "OUTPUT_PATH_INVALID", "NO_FILES"] as const
export type CodeGraphErrorCode = (typeof CODE_GRAPH_ERROR_CODES)[number]

export interface CodeGraphError {
  code: CodeGraphErrorCode
  message: string
}

export interface IndexedFileSummary {
  path: string
  language: CodeGraphLanguage | null
  nodeCount: number
  edgeCount: number
  ok: boolean
  error?: string
}

export interface SkippedLanguageReport {
  language: string
  reason: string
  files: number
}

export interface CodeGraphIndexRequest {
  force?: boolean
  maxFiles?: number
}

export interface CodeGraphIndexResult {
  outputPath: string
  schemaVersion: number
  totalFiles: number
  indexedFiles: IndexedFileSummary[]
  nodeCount: number
  edgeCount: number
  skippedLanguages: SkippedLanguageReport[]
}

export interface CodeGraphSearchRequest {
  query: string
  limit?: number
}

export interface CodeGraphSearchHit {
  nodeId: string
  nodeType: GraphNode["type"]
  name: string
  filePath?: string
  lineRange?: [number, number]
  score: number
}

export interface CodeGraphSearchResult {
  query: string
  hits: CodeGraphSearchHit[]
  totalMatches: number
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
}

export type { GraphEdge, GraphNode }
