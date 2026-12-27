import { applyModelResolution } from "../../../agents/registry/model-resolution"
import type { MatrixxConfig } from "../../../config"
import { isTddEnforcerEnabled, resolveSoftwareDevEnforcement } from "../../../config/schema"
import { getAgentModelRequirements } from "../../../shared/model/model-requirements"
import type { SubagentPolicyDeps } from "./index"

function defaultModelForAgent(pluginConfig: MatrixxConfig, agentId: string): string | undefined {
  const userModel = (pluginConfig.agents as Record<string, { model?: string } | undefined> | undefined)?.[agentId]?.model
  const requirement = getAgentModelRequirements(
    pluginConfig.modelRequirements ? { modelRequirements: pluginConfig.modelRequirements } : undefined,
  )[agentId]
  const resolution = applyModelResolution({
    globalOverrideModel: pluginConfig.global_model,
    uiSelectedModel: undefined,
    userModel,
    requirement,
    availableModels: new Set<string>(),
    systemDefaultModel: undefined,
  })
  // No blind chain[0] fallback here: injecting an unconfirmed model as an EXPLICIT
  // subagent input.model makes the native spawn hard-fail ("Model unavailable") in
  // environments where the hardcoded chains are not servable. Omitting the model
  // instead lets opencode fall back to the agent/session default (legacy spawn
  // behavior — model was optional in createSyncSession).
  return resolution?.model
}

function resolveDisabledSkills(pluginConfig: MatrixxConfig): Set<string> {
  const disabledSkills = new Set<string>(pluginConfig.disabled_skills ?? [])
  // Mirror agent-config-handler.ts: matrixx-self-config is opt-in and
  // tdd-enforcer is disabled by config, so both must be excluded everywhere
  // (including subagent skill resolution and software-dev enforcement).
  if (pluginConfig.matrixx_self_config?.enabled !== true) {
    disabledSkills.add("matrixx-self-config")
  }
  if (!isTddEnforcerEnabled(pluginConfig.tdd_enforcer)) {
    disabledSkills.add("tdd-enforcer")
  }
  return disabledSkills
}

export function buildSubagentPolicyDeps(pluginConfig: MatrixxConfig): SubagentPolicyDeps {
  const userDowngrades: Record<string, Record<string, string>> = {}
  for (const [category, entry] of Object.entries(pluginConfig.categories ?? {})) {
    if (entry?.complexity_downgrades) {
      userDowngrades[category] = entry.complexity_downgrades
    }
  }
  const enforcement = resolveSoftwareDevEnforcement(pluginConfig.softwareDevEnforcement)
  return {
    complexity: {
      downgrades: pluginConfig.complexityDowngrades,
      userDowngrades,
      defaultModelFor: (agentId: string) => defaultModelForAgent(pluginConfig, agentId),
    },
    tddEnabled: isTddEnforcerEnabled(pluginConfig.tdd_enforcer),
    enforcementMode: enforcement.mode,
    enabled: enforcement.enabled,
    disabledSkills: resolveDisabledSkills(pluginConfig),
    browserProvider: pluginConfig.browser_automation_engine?.provider ?? "playwright",
    softwareDevEnforcement: enforcement,
  }
}
