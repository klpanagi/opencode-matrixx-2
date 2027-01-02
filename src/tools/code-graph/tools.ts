import { z } from "zod"
import {
  CODE_GRAPH_DEFAULT_MAX_FILES,
  CODE_GRAPH_DEFAULT_OUTPUT_PATH,
} from "../../features/code-graph/constants"
import { describeError } from "../../features/code-graph/errors"
import { indexWorkspace } from "../../features/code-graph/indexer"
import { scrubRoot } from "../../features/code-graph/paths"
import { graphStatus, searchGraph } from "../../features/code-graph/query"
import type { MatrixxContext } from "../../plugin/tool/context"
import { defineTool, type MatrixxToolDefinition } from "../../shared/tool/define-tool"
import { CODE_GRAPH_TOOL_ACTIONS, CODE_GRAPH_TOOL_DESCRIPTION, CODE_GRAPH_TOOL_MAX_LIMIT, CODE_GRAPH_TOOL_NAME } from "./constants"
import type { CodeGraphToolDeps, CodeGraphToolErrorOutput } from "./types"

const ArgsSchema = z.object({
  action: z.enum(CODE_GRAPH_TOOL_ACTIONS).describe(
    "index: build/refresh the persisted knowledge graph; search: BM25-ranked node hits (requires query); status: graph existence and counts",
  ),
  query: z
    .string()
    .optional()
    .describe("Search text; required for action=search, ignored otherwise"),
  path: z
    .string()
    .optional()
    .describe("File or directory prefix to filter search hits by (e.g. src/hooks/)"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(CODE_GRAPH_TOOL_MAX_LIMIT)
    .optional()
    .describe(`Max hits for action=search (default 10, max ${CODE_GRAPH_TOOL_MAX_LIMIT})`),
})

function toolError(code: CodeGraphToolErrorOutput["error"]["code"], message: string): string {
  const output: CodeGraphToolErrorOutput = { ok: false, error: { code, message } }
  return JSON.stringify(output)
}

function validationError(error: z.ZodError): string {
  return toolError(
    "VALIDATION",
    error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "),
  )
}

export function createCodeGraphTool(
  ctx: MatrixxContext,
  deps: CodeGraphToolDeps = {},
): MatrixxToolDefinition {
  return defineTool(CODE_GRAPH_TOOL_NAME, {
    description: CODE_GRAPH_TOOL_DESCRIPTION,
    args: ArgsSchema.shape,
    async execute(args, context): Promise<string> {
      const parsed = ArgsSchema.safeParse(args)
      if (!parsed.success) return validationError(parsed.error)
      const { action, query, path, limit } = parsed.data
      const root = ctx.directory ?? context.directory
      const config = deps.loadConfig?.() ?? {
        outputPath: CODE_GRAPH_DEFAULT_OUTPUT_PATH,
        maxFiles: CODE_GRAPH_DEFAULT_MAX_FILES,
      }

      if (action === "index") {
        try {
          const result = await (deps.engines?.index ?? indexWorkspace)({
            root,
            config: { outputPath: config.outputPath, maxFiles: config.maxFiles, languages: config.languages },
            deps: deps.indexDeps,
          })
          return JSON.stringify(result)
        } catch (error) {
          return toolError("INDEX_FAILED", `code_graph index failed: ${scrubRoot(describeError(error), root)}`)
        }
      }

      if (action === "search") {
        const trimmed = typeof query === "string" ? query.trim() : ""
        if (trimmed === "") {
          return toolError("QUERY_REQUIRED", "action=search requires a non-empty 'query' argument")
        }
        try {
          const result = (deps.engines?.search ?? searchGraph)({
            root,
            config: { outputPath: config.outputPath },
            query: trimmed,
            limit,
            path,
          })
          return JSON.stringify(result)
        } catch (error) {
          return toolError("ENGINE_FAILED", `code_graph search failed: ${scrubRoot(describeError(error), root)}`)
        }
      }

      try {
        const result = (deps.engines?.status ?? graphStatus)({
          root,
          config: { outputPath: config.outputPath },
        })
        return JSON.stringify(result)
      } catch (error) {
        return toolError("ENGINE_FAILED", `code_graph status failed: ${scrubRoot(describeError(error), root)}`)
      }
    },
  })
}
