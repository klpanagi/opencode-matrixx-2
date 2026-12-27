import type {
  BrowserAutomationProvider,
  SoftwareDevEnforcementConfigInput,
  SoftwareDevEnforcementMode,
} from "../../../config/schema"
import { stripBackgroundArgs } from "./background-strip"
import type { ComplexityRewriteDeps } from "./complexity-rewrite"
import { applyComplexityRewrite } from "./complexity-rewrite"
import type { EnforcementResolverFn } from "./enforcement"
import { applySubagentEnforcement, applyTddGate } from "./enforcement"
import type { SkillResolverFn } from "./skill-prepend"
import { applySkillPrepend } from "./skill-prepend"

export { BACKGROUND_KEYS, stripBackgroundArgs } from "./background-strip"
export { applyComplexityRewrite, mouseCategoryFor } from "./complexity-rewrite"
export type { SubagentPolicyDenial, TddGateDeps } from "./enforcement"
export {
  applySubagentEnforcement,
  applyTddGate,
  codeWritingCategoryForAgent,
  resolveEnforcementTarget,
  SUBAGENT_POLICY_BLOCKED_ERROR_CODE,
  SubagentPolicyError,
  TDD_ENFORCER_SKILL,
  TDD_REQUIRED_ERROR_CODE,
} from "./enforcement"
export { applySkillPrepend, readLoadSkills } from "./skill-prepend"
export { buildSubagentPolicyDeps } from "./wiring"

export interface SubagentPolicyDeps {
  skillResolver?: SkillResolverFn
  complexity?: ComplexityRewriteDeps
  enforcementResolver?: EnforcementResolverFn
  tddEnabled?: boolean
  enforcementMode?: SoftwareDevEnforcementMode
  /** Master switch (softwareDevEnforcement.enabled). */
  enabled?: boolean
  /** Skills excluded from skill resolution and blocked by software-dev enforcement. */
  disabledSkills?: Set<string>
  browserProvider?: BrowserAutomationProvider
  /** Resolved softwareDevEnforcement config (orchestrators, executorsSubset, mode, enabled). */
  softwareDevEnforcement?: SoftwareDevEnforcementConfigInput | null
  log?: (message: string, data?: unknown) => void
}

export function applySubagentPolicy(
  input: { tool: string },
  output: { args: Record<string, unknown> },
  deps: SubagentPolicyDeps = {},
): void {
  if (input.tool !== "subagent") return
  const args = output.args
  if (!args || typeof args !== "object") return
  applyTddGate(args, { tddEnabled: deps.tddEnabled, mode: deps.enforcementMode })
  stripBackgroundArgs(args, deps.log)
  const loadSkills = applySkillPrepend(args, deps.skillResolver, {
    disabledSkills: deps.disabledSkills,
  })
  applyComplexityRewrite(args, deps.complexity, loadSkills)
  applySubagentEnforcement(args, loadSkills, {
    resolver: deps.enforcementResolver,
    enforcement: deps.softwareDevEnforcement,
    enabled: deps.enabled,
    mode: deps.enforcementMode,
    disabledSkills: deps.disabledSkills,
    browserProvider: deps.browserProvider,
  })
}
