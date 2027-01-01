import type { IndexWorkspaceDeps, indexWorkspace } from "../../features/code-graph/indexer"
import type { graphStatus, searchGraph } from "../../features/code-graph/query"
import type { CodeGraphLanguage } from "../../features/code-graph/types"

export interface CodeGraphToolConfig {
  outputPath: string
  maxFiles: number
  languages?: CodeGraphLanguage[]
}

export interface CodeGraphToolEngines {
  index?: typeof indexWorkspace
  search?: typeof searchGraph
  status?: typeof graphStatus
}

export interface CodeGraphToolDeps {
  /** Returns the resolved code_graph config; defaults to the built-in output path and max files. */
  loadConfig?: () => CodeGraphToolConfig
  /** Deps threaded into the real indexWorkspace (e.g. an injected analyzer for tests). */
  indexDeps?: IndexWorkspaceDeps
  /** Engine overrides; defaults wire to the real feature engine. */
  engines?: CodeGraphToolEngines
}

export type CodeGraphToolErrorCode = "QUERY_REQUIRED" | "VALIDATION" | "INDEX_FAILED" | "ENGINE_FAILED"

export interface CodeGraphToolErrorOutput {
  ok: false
  error: {
    code: CodeGraphToolErrorCode
    message: string
  }
}
