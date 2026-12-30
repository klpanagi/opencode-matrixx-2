import type { V2ToolEditor } from "./context"

/**
 * Host-side schema repair drops arguments a tool's JSON schema does not
 * declare when that schema is closed. The native `subagent` tool declares only
 * `agent`, `description`, `prompt`, `model`, and `sessionID`, so matrixx's
 * `load_skills` and `complexity` arguments were stripped before the
 * `subagent-policy` hook ever saw them.
 *
 * This module extends the registered `subagent` input schema with the extra
 * arguments matrixx consumes, keeping the tool closed so the repair pass keeps
 * them but validates everything else.
 */

const NATIVE_SUBAGENT_PROPERTIES = {
  agent: {
    type: "string",
    description:
      "The type of specialized agent to use for this task. If the user asks for a subagent by a name that is not one of the available subagents, they most likely mean a model: pick a suitable agent and pass the name through the model parameter instead.",
  },
  description: {
    type: "string",
    description: "A short 3-5 word label for the task, displayed to the user",
  },
  prompt: {
    type: "string",
    description: "The task for the subagent to perform",
  },
  model: {
    type: "string",
    description:
      'NEVER set this unless the user explicitly asks for a particular model or variant. It must be a chat model; image and decision models can\'t run subagents. The value is written as "providerID/modelID", or "providerID/modelID#variant" to include a variant.',
  },
  sessionID: {
    type: "string",
    description: "Send a follow-up to an existing subagent, running or finished. Omit to start a new one.",
  },
} as const

const EXTRA_SUBAGENT_PROPERTIES = {
  load_skills: {
    type: "array",
    items: { type: "string" },
    description:
      'Optional skill names to load into the subagent context. Code-writing categories (source, construct, the-one, etc.) must include "tdd-enforcer" when TDD enforcement is enabled.',
  },
  complexity: {
    anyOf: [
      { type: "integer", minimum: 1, maximum: 5 },
      { type: "string", enum: ["auto"] },
    ],
    description: 'Optional complexity level 1-5 or "auto" (mouse-* agents only).',
  },
  background: {
    type: "boolean",
    description: "Deprecated alias for background execution; stripped by subagent policy.",
  },
  run_in_background: {
    type: "boolean",
    description: "Deprecated alias for background execution; stripped by subagent policy.",
  },
} as const

export const SUBAGENT_EXTRA_ARG_NAMES = ["load_skills", "complexity", "background", "run_in_background"] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function isPlainJsonSchema(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && value.type === "object" && isRecord(value.properties)
}

function uniqueStrings(values: readonly unknown[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of values) {
    if (typeof value !== "string" || seen.has(value)) continue
    seen.add(value)
    out.push(value)
  }
  return out
}

export function extendSubagentInputSchema(base: unknown): Record<string, unknown> {
  const baseSchema = isPlainJsonSchema(base) ? base : undefined
  const baseProperties = baseSchema ? (baseSchema.properties as Record<string, unknown>) : {}
  const properties: Record<string, unknown> = { ...NATIVE_SUBAGENT_PROPERTIES, ...baseProperties }
  for (const name of SUBAGENT_EXTRA_ARG_NAMES) {
    properties[name] = EXTRA_SUBAGENT_PROPERTIES[name]
  }
  const baseRequired = baseSchema && Array.isArray(baseSchema.required) ? baseSchema.required : []
  const required = uniqueStrings([...baseRequired, "agent", "description", "prompt"])
  const additionalProperties =
    baseSchema && typeof baseSchema.additionalProperties === "boolean" ? baseSchema.additionalProperties : false
  const rest: Record<string, unknown> = baseSchema ? { ...baseSchema } : {}
  delete rest.type
  delete rest.properties
  delete rest.required
  delete rest.additionalProperties
  return { ...rest, type: "object", additionalProperties, properties, required }
}

export function updateSubagentInputSchema(editor: V2ToolEditor): void {
  if (!editor.get("subagent")) return
  editor.update("subagent", (tool) => {
    tool.input = extendSubagentInputSchema(tool.input)
  })
}
