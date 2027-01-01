import { z } from "zod"

export const CODE_GRAPH_LANGUAGES = [
  "typescript",
  "tsx",
  "javascript",
  "jsx",
  "python",
  "go",
  "rust",
  "java",
] as const

export const CodeGraphLanguageSchema = z.enum(CODE_GRAPH_LANGUAGES)

export const CodeGraphConfigSchema = z.object({
  /** Enable the native code-graph indexer and `code_graph` tool (default: false — opt-in feature) */
  enabled: z.boolean().default(false),
  /** Restrict indexing to a subset of shipped languages; omitted = all shipped languages */
  languages: z.array(CodeGraphLanguageSchema).optional(),
  /** Upper bound on files parsed per index run (default: 2000) */
  max_files: z.number().int().positive().default(2000),
  /** Output path for the persisted knowledge graph, relative to the project root
   * (default: .matrixx/code-graph/knowledge-graph.json) */
  output: z.string().default(".matrixx/code-graph/knowledge-graph.json"),
})

export type CodeGraphConfig = z.infer<typeof CodeGraphConfigSchema>
