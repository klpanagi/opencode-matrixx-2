import type {
  BrowserAutomationProvider,
  SoftwareDevEnforcementConfigInput,
  SoftwareDevEnforcementMode,
} from "../../../config/schema"
import {
  isCodeWritingPrompt,
  SOFTWARE_DEV_ENFORCEMENT_MARKER,
} from "../../../shared/software-dev-enforcement/constants"
import { resolveSoftwareDevEnforcementContent } from "../../../shared/software-dev-enforcement/payload"
import {
  isSoftwareDevOrchestratorTarget,
  SATI_EXECUTOR_CATEGORY,
} from "../../../shared/software-dev-enforcement/targets"
import { isCodeWritingCategory } from "../../../shared/subagent/delegation-constants"
import { mouseCategoryFor } from "./complexity-rewrite"
import { LOAD_SKILLS_KEY, readLoadSkills } from "./skill-prepend"

export type EnforcementResolverFn = typeof resolveSoftwareDevEnforcementContent

export const TDD_ENFORCER_SKILL = "tdd-enforcer"
export const TDD_REQUIRED_ERROR_CODE = "tdd_required"
export const SUBAGENT_POLICY_BLOCKED_ERROR_CODE = "subagent_policy_blocked"

const SATI_AGENT = "sati"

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

export type EnforcementTargetKind = "orchestrator" | "executor"

export interface EnforcementTarget {
  /** Normalized agent name passed to the payload resolver. */
  target: string
  kind: EnforcementTargetKind
  category?: string
}

export interface EnforcementDeps {
  resolver?: EnforcementResolverFn
  /** Resolved or raw softwareDevEnforcement config. */
  enforcement?: SoftwareDevEnforcementConfigInput | null
  /** Master switch (softwareDevEnforcement.enabled) override. */
  enabled?: boolean
  /** Enforcement mode override (already resolved into deps.enforcementMode). */
  mode?: SoftwareDevEnforcementMode
  disabledSkills?: Set<string>
  browserProvider?: BrowserAutomationProvider
}

/**
 * Resolve the software-dev enforcement target for a raw subagent `agent` arg.
 *
 * - orchestrators (morpheus + niobe by default, config-overridable) -> full template.
 * - real code-writing executors (`mouse-<category>` via `mouseCategoryFor`,
 *   `sati` -> `construct`) -> executor subset.
 * - everything else (read-only, oracle/keymaker, plan, plain mouse,
 *   transmission) -> undefined.
 */
export function resolveEnforcementTarget(
  agent: string | undefined,
  enforcement?: SoftwareDevEnforcementConfigInput | null,
): EnforcementTarget | undefined {
  if (typeof agent !== "string") return undefined
  const normalized = agent.trim().toLowerCase()
  if (normalized === "") return undefined
  if (isSoftwareDevOrchestratorTarget(normalized, enforcement)) {
    return { target: normalized, kind: "orchestrator" }
  }
  const category = mouseCategoryFor(normalized)
  if (category && isCodeWritingCategory(category)) {
    return { target: normalized, category, kind: "executor" }
  }
  if (normalized === SATI_AGENT) {
    return { target: SATI_AGENT, category: SATI_EXECUTOR_CATEGORY, kind: "executor" }
  }
  return undefined
}

function effectiveEnforcement(deps: EnforcementDeps): SoftwareDevEnforcementConfigInput {
  const base = deps.enforcement ?? {}
  return {
    ...base,
    ...(deps.enabled === undefined ? {} : { enabled: deps.enabled }),
    ...(deps.mode === undefined ? {} : { mode: deps.mode }),
  }
}

function blockedRemediation(error: string): Record<string, unknown> | undefined {
  const disabledSkill = error.match(/skill "([^"]+)" is disabled via disabled_skills/)
  if (disabledSkill) {
    return { disabled_skills: [disabledSkill[1]] }
  }
  if (error.includes('requires load_skills to include "tdd-enforcer"')) {
    return { load_skills: [TDD_ENFORCER_SKILL] }
  }
  const notFound = error.match(/^Skills not found: ([^.]+)\. Available:/)
  if (notFound) {
    return { load_skills: notFound[1].split(",").map((name) => name.trim()).filter(Boolean) }
  }
  return undefined
}

/**
 * Single subagent-policy enforcement pass (replaces the deleted legacy
 * subagent tool hook).
 *
 * - Executor targets require a code-writing prompt shape; orchestrators do not
 *   (preserved from the legacy hook distinction).
 * - Resolver errors (explicit disabled_skills block, failClosed missing
 *   tdd-enforcer, unavailable skill) fail closed BEFORE spawn via a structured
 *   SubagentPolicyError (`subagent_policy_blocked`) — never as prompt text.
 * - Resolver content is prepended once inside a system-reminder wrapper;
 *   the marker dedupes repeated passes.
 * - `enabled=false` yields null content/error from the payload (no mutation)
 *   unless an explicit disabled_skills entry fails closed.
 */
export function applySubagentEnforcement(
  args: Record<string, unknown>,
  loadSkills: string[] = [],
  deps: EnforcementDeps = {},
): boolean {
  const agent = args.agent
  if (typeof agent !== "string") return false
  const prompt = args.prompt
  if (typeof prompt !== "string" || prompt === "") return false
  if (prompt.includes(SOFTWARE_DEV_ENFORCEMENT_MARKER)) return false

  const enforcement = effectiveEnforcement(deps)
  const target = resolveEnforcementTarget(agent, enforcement)
  if (!target) return false
  if (target.kind === "executor" && !isCodeWritingPrompt(prompt)) return false

  const resolver = deps.resolver ?? resolveSoftwareDevEnforcementContent
  const result = resolver(target.target, target.category, loadSkills, {
    enforcement,
    disabledSkills: deps.disabledSkills,
    browserProvider: deps.browserProvider,
  })
  if (result.error) {
    throw new SubagentPolicyError(
      SUBAGENT_POLICY_BLOCKED_ERROR_CODE,
      result.error,
      blockedRemediation(result.error),
    )
  }
  if (!result.content) return false
  args.prompt = `<system-reminder>${SOFTWARE_DEV_ENFORCEMENT_MARKER}\n${result.content}</system-reminder>\n${prompt}`
  return true
}
