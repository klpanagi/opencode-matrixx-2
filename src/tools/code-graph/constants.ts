import { CODE_GRAPH_MAX_SEARCH_LIMIT } from "../../features/code-graph/constants"

export const CODE_GRAPH_TOOL_NAME = "code_graph" as const

export const CODE_GRAPH_TOOL_ACTIONS = ["index", "search", "status"] as const
export type CodeGraphToolAction = (typeof CODE_GRAPH_TOOL_ACTIONS)[number]

export const CODE_GRAPH_TOOL_DESCRIPTION =
  "Index the workspace into a persistent code knowledge graph, search it with BM25, " +
  "or report graph status. action=index (re)builds the graph file; action=search " +
  "requires query and returns ranked symbol hits (pass path to filter by file or " +
  "directory); action=status reports whether the graph exists and its counts. " +
  "Never auto-indexes: run action=index first."

export const CODE_GRAPH_TOOL_MAX_LIMIT = CODE_GRAPH_MAX_SEARCH_LIMIT
