import { createBuiltinAgents } from "../../agents";
import { createMouseAgentWithOverrides } from "../../agents/definitions/mouse";
import {
  buildCompactContextDisciplineSection,
  buildExploreDisciplineSection,
  buildHeadroomSection,
} from "../../agents/shared/dynamic-agent-prompt-builder";
import type { MatrixxConfig } from "../../config";
import { isTddEnforcerEnabled } from "../../config/schema";
import { log } from "../../shared";
import { type ContextModeConfigInput, getContextModeForPrompts, resolveGrepGlobUsable, setContextModeForPrompts } from "../../shared/policy/context-mode-enforcement";
import type { BuiltinSkill } from "../../skills";
import { loadInstalledPacks } from "../../skills/packs/loader";
import { resolvePacksRoot } from "../../skills/packs/store";
import { reorderAgentsByPriority } from "./agent-priority-order";
import { buildOracleAgentConfig } from "./oracle-agent-config-builder";
import { buildPlanDemoteConfig } from "./plan-model-inheritance";
import type { PluginComponents } from "./plugin-components-loader";

// Module-level tool names cache, set once at startup by index.ts
let _availableToolNames: string[] = []
export function setAvailableToolNames(names: string[]) {
  _availableToolNames = names
}
export function getAvailableToolNames(): string[] {
  return _availableToolNames
}

export function injectContextDiscipline(
  availableToolNames: string[],
  agents: Record<string, Record<string, unknown>>,
  contextMode?: ContextModeConfigInput,
): void {
  const hasContextMode = availableToolNames.some((n) => n.startsWith("ctx_"));
  const hasHeadroom = availableToolNames.some((n) => n.startsWith("headroom_"));
  if (!(hasContextMode || hasHeadroom)) return;
  const hasGrepGlob = resolveGrepGlobUsable(availableToolNames, contextMode ?? getContextModeForPrompts());
  const exploreAgents = new Set(["trinity", "operator", "seraph", "smith", "merovingian", "construct"])
  for (const [name, cfg] of Object.entries(agents)) {
    if (name === "morpheus" || name === "keymaker") continue;
    if (!cfg || typeof cfg.system !== "string") continue;
    if (cfg.system.includes("Context Discipline") || cfg.system.includes("context-mode — MANDATORY routing rules")) continue;
    const normalized = name.toLowerCase();
    const modelRef = cfg.model as { id?: unknown } | undefined;
    const modelID = typeof modelRef?.id === "string" ? modelRef.id : undefined;
    let discipline = "";
    if (exploreAgents.has(normalized) || normalized === "oracle") {
      discipline = buildExploreDisciplineSection(hasContextMode, hasHeadroom, hasGrepGlob, modelID);
    } else {
      const compact = buildCompactContextDisciplineSection(hasContextMode, hasGrepGlob, undefined, modelID);
      const headroom = buildHeadroomSection(hasHeadroom, undefined, modelID);
      discipline = [compact, headroom].filter(Boolean).join("\n\n");
    }
    if (discipline) {
      cfg.system = `${cfg.system}\n\n${discipline}`;
    }
  }
}

type AgentConfigRecord = Record<string, Record<string, unknown> | undefined> & {
  build?: Record<string, unknown>;
  plan?: Record<string, unknown>;
};

function hasConfiguredDefaultAgent(config: Record<string, unknown>): boolean {
  const defaultAgent = config.default_agent;
  return typeof defaultAgent === "string" && defaultAgent.trim().length > 0;
}

/**
 * Resolves installed skill-pack skills for agent prompts.
 *
 * Packs are optional and untrusted: a missing config block, an explicit
 * `enabled: false`, or any filesystem failure yields no discovered skills so
 * plugin initialization never breaks on pack errors.
 */
export function resolveDiscoveredPackSkills(pluginConfig: MatrixxConfig): BuiltinSkill[] {
  const skillPacks = pluginConfig.skill_packs;
  if (!skillPacks || skillPacks.enabled === false) return [];
  try {
    return loadInstalledPacks({
      root: resolvePacksRoot({ root: skillPacks.root }),
      disabledPacks: skillPacks.disabled_packs,
      disabledSkills: skillPacks.disabled_skills,
    });
  } catch (error) {
    log("[agent-config] skill pack discovery failed", { error: String(error) });
    return [];
  }
}

export async function applyAgentConfig(params: {
  config: Record<string, unknown>;
  pluginConfig: MatrixxConfig;
  ctx: { directory: string; client?: unknown };
  pluginComponents: PluginComponents;
}): Promise<Record<string, unknown>> {
  const migratedDisabledAgents = params.pluginConfig.disabled_agents;

  const allDiscoveredSkills: BuiltinSkill[] = resolveDiscoveredPackSkills(params.pluginConfig);

  const browserProvider =
    params.pluginConfig.browser_automation_engine?.provider ?? "playwright";
  const currentModel = params.config.model as string | undefined;
  const disabledSkills = new Set<string>(params.pluginConfig.disabled_skills ?? []);
  // matrixx-self-config is heavy and opt-in: exclude from all agents by default.
  if (params.pluginConfig.matrixx_self_config?.enabled !== true) {
    disabledSkills.add("matrixx-self-config");
  }
  if (!isTddEnforcerEnabled(params.pluginConfig.tdd_enforcer)) {
    disabledSkills.add("tdd-enforcer");
  }
  setContextModeForPrompts(params.pluginConfig.context_mode);
  const availableToolNames = getAvailableToolNames()

  const builtinAgents = await createBuiltinAgents(
    migratedDisabledAgents,
    params.pluginConfig.agents,
    params.ctx.directory,
    undefined,
    params.pluginConfig.categories,
    allDiscoveredSkills,
    undefined,
    browserProvider,
    currentModel,
    disabledSkills,
    params.pluginConfig.global_model,
    availableToolNames,
  );

  const pluginAgents = params.pluginComponents.agents;

  const isMorpheusEnabled = params.pluginConfig.morpheus_agent?.disabled !== true;
  const builderEnabled =
    params.pluginConfig.morpheus_agent?.default_builder_enabled ?? false;
  const plannerEnabled = params.pluginConfig.morpheus_agent?.planner_enabled ?? true;
  const replacePlan = params.pluginConfig.morpheus_agent?.replace_plan ?? true;
  const shouldDemotePlan = plannerEnabled && replacePlan;

  const configAgent = params.config.agent as AgentConfigRecord | undefined;

  if (isMorpheusEnabled && builtinAgents.morpheus) {
    if (!hasConfiguredDefaultAgent(params.config)) {
      (params.config as { default_agent?: string }).default_agent = "morpheus";
    }

    const agentConfig: Record<string, unknown> = {
      morpheus: builtinAgents.morpheus,
    };

    agentConfig.mouse = createMouseAgentWithOverrides(
      params.pluginConfig.agents?.mouse,
      undefined,
    );

    if (builderEnabled) {
      const { name: _buildName, ...buildConfigWithoutName } =
        configAgent?.build ?? {};
      const override = params.pluginConfig.agents?.["OpenCode-Builder"];
      const base = {
        ...buildConfigWithoutName,
        description: `${(configAgent?.build?.description as string) ?? "Build agent"} (OpenCode default)`,
      };
      agentConfig["OpenCode-Builder"] = override ? { ...base, ...override } : base;
    }

    if (plannerEnabled) {
      const oracleOverride = params.pluginConfig.agents?.oracle;

      agentConfig.oracle = await buildOracleAgentConfig({
        configAgentPlan: configAgent?.plan,
        pluginOracleOverride: oracleOverride,
        userCategories: params.pluginConfig.categories,
        currentModel,
        globalOverrideModel: params.pluginConfig.global_model,
        modelRequirements: params.pluginConfig.modelRequirements,
        pluginConfig: params.pluginConfig,
        directory: params.ctx.directory,
        browserProvider,
        disabledSkills,
      });
    }

    const filteredConfigAgents = configAgent
      ? Object.fromEntries(
          Object.entries(configAgent).filter(([key]) => {
            if (key === "build") return false;
            if (key === "plan" && shouldDemotePlan) return false;
            if (key in builtinAgents) return false;
            return true;
          }),
        )
      : {};

    const migratedBuild = configAgent?.build ?? {};

    const planDemoteConfig = shouldDemotePlan
      ? buildPlanDemoteConfig(
          agentConfig.oracle as Record<string, unknown> | undefined,
          params.pluginConfig.agents?.plan as Record<string, unknown> | undefined,
        )
      : undefined;

    params.config.agent = {
      ...agentConfig,
      ...Object.fromEntries(
        Object.entries(builtinAgents).filter(([key]) => key !== "morpheus"),
      ),
      ...pluginAgents,
      ...filteredConfigAgents,
      build: { ...migratedBuild, mode: "subagent", hidden: true },
      ...(planDemoteConfig ? { plan: planDemoteConfig } : {}),
    };
  } else {
    params.config.agent = {
      ...builtinAgents,
      ...pluginAgents,
      ...configAgent,
    };
  }

  if (params.config.agent) {
    params.config.agent = reorderAgentsByPriority(
      params.config.agent as Record<string, unknown>,
    );
  }

  if (params.config.agent) {
    injectContextDiscipline(availableToolNames, params.config.agent as Record<string, Record<string, unknown>>, params.pluginConfig.context_mode);
  }

  const agentResult = params.config.agent as Record<string, unknown>;
  log("[config-handler] agents loaded", { agentKeys: Object.keys(agentResult) });
  return agentResult;
}
