import type { SoftwareDevEnforcementMode } from "../../../config/schema"
import {
  isCodeWritingPrompt,
  SOFTWARE_DEV_ENFORCEMENT_MARKER,
} from "../../../hooks/software-dev-enforcement/constants"
import { resolveSoftwareDevEnforcementContent } from "../../../shared/software-dev-enforcement/payload"
import { isCodeWritingCategory } from "../../../shared/subagent/delegation-constants"
import { mouseCategoryFor } from "./complexity-rewrite"
import { LOAD_SKILLS_KEY, readLoadSkills } from "./skill-prepend"

export type EnforcementResolverFn = typeof resolveSoftwareDevEnforcementContent

export const TDD_ENFORCER_SKILL = "tdd-enforcer"
export const TDD_REQUIRED_ERROR_CODE = "tdd_required"

export interface SubagentPolicyDenial {
  error: string
  message: string
  remediation?: Record<string, unknown>
}

/**
 * Structured failClosed denial thrown from the subagent policy path before
 * the native subagent tool spawns a child session. Carries a machine-readable
 * error code + remediation payload alongside the human-readable message.
 */
export class SubagentPolicyError extends Error {
  readonly code: string
  readonly error: string
  readonly remediation?: Record<string, unknown>

  constructor(code: string, message: string, remediation?: Record<string, unknown>) {
    super(`[subagent-policy] ${code}: ${message}`)
    this.name = "SubagentPolicyError"
    this.code = code
    this.error = code
    this.remediation = remediation
  }

  toJSON(): SubagentPolicyDenial {
    return {
      error: this.code,
      message: this.message,
      ...(this.remediation ? { remediation: this.remediation } : {}),
    }
  }
}

export interface TddGateDeps {
  tddEnabled?: boolean
  mode?: SoftwareDevEnforcementMode
}

/**
 * Resolve the effective code-writing category for a subagent target.
 * Real Mouse workers use `mouse-<category>` ids; plain category names are
 * accepted too. Read-only/plan/orchestrator/transmission targets resolve to
 * undefined and stay ungated.
 */
export function codeWritingCategoryForAgent(agent: string | undefined): string | undefined {
  if (typeof agent !== "string") return undefined
  const normalized = agent.trim().toLowerCase()
  if (normalized === "") return undefined
  const category = mouseCategoryFor(normalized) ?? normalized
  return isCodeWritingCategory(category) ? category : undefined
}

/**
 * Pre-spawn TDD gate for code-writing subagent delegations (issue #127).
 *
 * - failClosed (default): throw a structured `tdd_required` denial with
 *   `remediation: { load_skills: ["tdd-enforcer"] }`; the tool call never spawns.
 * - autoAppend: prepend `tdd-enforcer` to `load_skills` (deduped) so the
 *   existing skill-prepend path injects its content.
 *
 * Returns true when the gate modified args (autoAppend); throws in failClosed
 * mode when the skill is missing; returns false when the call is allowed/ungated.
 */
export function applyTddGate(
  args: Record<string, unknown>,
  deps: TddGateDeps = {},
): boolean {
  const tddEnabled = deps.tddEnabled ?? true
  if (!tddEnabled) return false
  const category = codeWritingCategoryForAgent(
    typeof args.agent === "string" ? args.agent : undefined,
  )
  if (!category) return false
  const skills = readLoadSkills(args) ?? []
  if (skills.includes(TDD_ENFORCER_SKILL)) return false
  const mode = deps.mode ?? "failClosed"
  if (mode === "autoAppend") {
    args[LOAD_SKILLS_KEY] = [...skills, TDD_ENFORCER_SKILL]
    return true
  }
  throw new SubagentPolicyError(
    TDD_REQUIRED_ERROR_CODE,
    `TDD enforcement (issue #127): category "${category}" writes code and requires ` +
      `load_skills to include "tdd-enforcer". Add "tdd-enforcer" to load_skills. ` +
      `See docs/guides/quality.md Part B.`,
    { load_skills: [TDD_ENFORCER_SKILL] },
  )
}

export function applySubagentEnforcement(
  args: Record<string, unknown>,
  loadSkills: string[] = [],
  resolver: EnforcementResolverFn = resolveSoftwareDevEnforcementContent,
): boolean {
  const agent = args.agent
  if (typeof agent !== "string") return false
  const category = mouseCategoryFor(agent)
  if (!category || !isCodeWritingCategory(category)) return false
  const prompt = args.prompt
  if (typeof prompt !== "string" || prompt === "") return false
  if (prompt.includes(SOFTWARE_DEV_ENFORCEMENT_MARKER)) return false
  if (!isCodeWritingPrompt(prompt)) return false
  const result = resolver("mouse", category, loadSkills, {})
  const payload = result.content ?? result.error ?? undefined
  if (!payload) return false
  args.prompt = `<system-reminder>${SOFTWARE_DEV_ENFORCEMENT_MARKER}\n${payload}</system-reminder>\n${prompt}`
  return true
}
