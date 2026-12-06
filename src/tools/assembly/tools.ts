import { z } from "zod"
import type { AssemblyConfig } from "../../config/schema/assembly"
import { isAssemblyDisabled } from "../../features/assembly-state"
import type { NativeSubagentClient } from "../../shared/session/native-subagent"
import { defineTool, type MatrixxToolDefinition } from "../../shared/tool/define-tool"
import { executeAssembly } from "./assembly-executor"
import { AssemblyConfigError } from "./provider-selector"
import { TOOL_DESCRIPTION } from "./tool-description"
import { AssemblyArgsSchema, AssemblyModeSchema } from "./types"

export interface AssemblyToolOptions {
  client: NativeSubagentClient
  pluginConfig?: { assembly?: AssemblyConfig }
}

export function createAssemblyTool(options: AssemblyToolOptions): MatrixxToolDefinition {
  return defineTool("assembly", {
    description: TOOL_DESCRIPTION,
    args: {
      question: z.string().min(1).describe("The question or decision to reach consensus on"),
      voters: z
        .number()
        .int()
        .min(2)
        .max(5)
        .optional()
        .describe("Number of voters (2-5, default from config)"),
      rounds: z
        .number()
        .int()
        .min(1)
        .max(3)
        .optional()
        .describe("Hard cap on rounds; extra rounds run only on disagreement (1-3)"),
      mode: AssemblyModeSchema.optional().describe("consensus (default), debate, or critique"),
      models: z
        .array(z.string())
        .min(2)
        .optional()
        .describe("Override voter models as ['providerID:modelID', ...] (at least 2)"),
      synthesizer: z
        .string()
        .optional()
        .describe("Override the narrating model as 'providerID:modelID'"),
      budget_ms: z
        .number()
        .int()
        .min(5_000)
        .max(900_000)
        .optional()
        .describe("Maximum total wall-clock time for this run, in milliseconds"),
    },
    async execute(args, toolContext) {
      if (isAssemblyDisabled(toolContext.sessionID)) {
        return "Assembly is disabled for this session. Run `/assembly enable` to re-enable it."
      }

      const parsed = AssemblyArgsSchema.parse(args)
      toolContext.metadata({ title: "Assembly: voting" })

      try {
        const output = await executeAssembly({
          client: options.client,
          args: parsed,
          config: options.pluginConfig?.assembly,
          sessionID: toolContext.sessionID,
          signal: toolContext.abort,
        })

        toolContext.metadata({
          title: `Assembly: ${output.metadata.confidence} confidence`,
          metadata: { ...output.metadata },
        })

        return {
          title: `Assembly (${output.metadata.confidence} confidence)`,
          output: output.finalConsensus,
          metadata: { ...output.metadata },
        }
      } catch (error) {
        if (error instanceof AssemblyConfigError) {
          return `Assembly configuration error: ${error.message}`
        }
        throw error
      }
    },
  })
}
