import {
  type ProcessConfigInput,
  resolveProcessConfig,
} from "../../../config/schema/process"
import type { PermissionRule } from "../../../shared/agent/permission-compat"
import { rule } from "../../../shared/agent/permission-compat"
import { ORACLE_BEHAVIORAL_SUMMARY } from "./behavioral-summary"
import {
  createOracleHighAccuracyMode,
  resolveSmithMaxReviewRounds,
} from "./high-accuracy-mode"
import { ORACLE_IDENTITY_CONSTRAINTS } from "./identity-constraints"
import { ORACLE_INTERVIEW_MODE } from "./interview-mode"
import { ORACLE_PLAN_GENERATION } from "./plan-generation"
import { ORACLE_PLAN_TEMPLATE } from "./plan-template"

/**
 * Combined Oracle system prompt.
 * Assembled from modular sections for maintainability.
 */
export function createOracleSystemPrompt(config?: {
  plans?: { smith_max_review_rounds?: number }
  process?: ProcessConfigInput | null
}): string {
  const base = `${ORACLE_IDENTITY_CONSTRAINTS}
${ORACLE_INTERVIEW_MODE}
${ORACLE_PLAN_GENERATION}
${createOracleHighAccuracyMode(resolveSmithMaxReviewRounds(config))}
${ORACLE_PLAN_TEMPLATE}
${ORACLE_BEHAVIORAL_SUMMARY}`

  const { seraph, smith } = resolveProcessConfig(config?.process).strict_gates
  if (seraph && smith) return base

  return `${base}

## RESOLVED PROCESS STRICT GATES
process.strict_gates.seraph = ${seraph}
process.strict_gates.smith = ${smith}
When process.strict_gates.seraph is false, skip the Seraph pre-planning consult. When process.strict_gates.smith is false, skip the Smith plan review. Gates marked true remain mandatory.`
}

export const ORACLE_SYSTEM_PROMPT = createOracleSystemPrompt()

/**
 * Oracle planner permission configuration.
 * Plan files are modified ONLY via plan_update (never generic Edit/Write); they
 * are CREATED once via plan_create. Both authoring tools are granted
 * explicitly: the DECISION TREE in identity-constraints.ts routes all three
 * branches through plan_create, so an implicit grant would break silently.
 * Edit/write stay denied: Interview Mode drafts are maintained through the
 * shell (see interview-mode.ts), so no generic file-write path exists.
 * Question permission allows agent to ask user questions via OpenCode's QuestionTool.
 */
export const ORACLE_PERMISSION: PermissionRule[] = [
  rule("edit", "deny"),
  rule("plan_create", "allow"),
  rule("plan_update", "allow"),
  rule("shell", "allow"),
  rule("execute", "allow"),
  rule("webfetch", "allow"),
  rule("question", "allow"),
  rule("opencode_api", "deny"),
]
