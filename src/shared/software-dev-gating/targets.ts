import {
  resolveSoftwareDevEnforcement,
  type SoftwareDevEnforcementConfigInput,
} from "../../config/schema"
import { isCodeWritingCategory } from "../subagent/delegation-constants"

/** Sati is the frontend specialist and maps to the construct code-writing category. */
export const SATI_EXECUTOR_CATEGORY = "construct"

function executorCategoryFor(agentToUse: string): string | undefined {
  if (agentToUse === "sati") return SATI_EXECUTOR_CATEGORY
  if (!agentToUse.startsWith("mouse-")) return undefined
  return agentToUse.slice("mouse-".length)
}

/**
 * Precedence-aware helpers for software-dev enforcement (spec §8).
 * Pure derivations over resolved config; no I/O, no prompt mutation.
 */
export function isSoftwareDevOrchestratorTarget(
  agentToUse: string | undefined,
  enforcement?: SoftwareDevEnforcementConfigInput | null,
): boolean {
  if (!agentToUse) return false
  const { orchestrators } = resolveSoftwareDevEnforcement(enforcement)
  const lower = agentToUse.toLowerCase()
  return orchestrators.some((name) => name.toLowerCase() === lower)
}

/**
 * Real executor targets are code-writing Mouse workers (`mouse-<category>`
 * where the category is code-writing) plus `sati` (mapped to `construct`).
 * Plain `mouse`, `mouse-transmission`, read-only, plan and orchestrator
 * targets are not executors.
 */
export function isSoftwareDevExecutorTarget(agentToUse: string | undefined): boolean {
  if (!agentToUse) return false
  const normalized = agentToUse.trim().toLowerCase()
  return isCodeWritingCategory(executorCategoryFor(normalized))
}

/**
 * Fail-closed error for a required skill blocked by an explicit
 * disabled_skills entry. Same channel as skill-resolver errors:
 * returned as a string, never thrown, never silently bypassed.
 */
export function softwareDevDisabledSkillError(requiredSkill: string): string {
  return (
    `Software-dev enforcement: skill "${requiredSkill}" is disabled via disabled_skills, ` +
    `but it is required for this delegation. Re-enable "${requiredSkill}" ` +
    `or abandon the code task. Explicit disabled_skills entries are never silently bypassed.`
  )
}
