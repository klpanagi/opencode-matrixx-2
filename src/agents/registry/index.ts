import type { BrowserAutomationProvider, CategoriesConfig } from "../../config/schema"
import { fetchAvailableModels } from "../../shared"
import { createProviderCacheSnapshot } from "../../shared/model/provider-cache-snapshot"
import { CATEGORY_DESCRIPTIONS } from "../../shared/subagent/delegation-constants"
import { mergeCategories } from "../../shared/tool/merge-categories"
import type { BuiltinSkill } from "../../skills"
import { ANALYST_PROMPT_METADATA, createAnalystAgent } from "../definitions/analyst"
import { CIPHER_PROMPT_METADATA, createCipherAgent } from "../definitions/cipher"
import { CONSTRUCT_PROMPT_METADATA, createConstructAgent } from "../definitions/construct"
import { createKeymakerAgent } from "../definitions/keymaker"
import { createMerovingianAgent, MEROVINGIAN_PROMPT_METADATA, ORACLE_PROMPT_METADATA } from "../definitions/merovingian"
import { createMorpheusAgent } from "../definitions/morpheus"
import { MOUSE_SUBAGENT_PROMPT_METADATA, mouseSubagentFactories } from "../definitions/mouse-subagents"
import { createNiobeAgent, niobePromptMetadata } from "../definitions/niobe"
import { createOperatorAgent, OPERATOR_PROMPT_METADATA } from "../definitions/operator"
import { createSatiAgent } from "../definitions/sati"
import { createSentinelAgent, SENTINEL_PROMPT_METADATA } from "../definitions/sentinel"
import { createSeraphAgent, seraphPromptMetadata } from "../definitions/seraph"
import { createSmithAgent, smithPromptMetadata } from "../definitions/smith"
import { createTrinityAgent, TRINITY_PROMPT_METADATA } from "../definitions/trinity"
import type { AgentConfig } from "../shared/agent-config"
import { buildCustomAgentMetadata, parseRegisteredAgentSummaries } from "../shared/custom-agent-summaries"
import type { AvailableCategory } from "../shared/dynamic-agent-prompt-builder"
import type { AgentFactory, AgentOverrides, AgentPromptMetadata, BuiltinAgentName } from "../shared/types"
import { buildAvailableSkills } from "./available-skills"
import { collectPendingBuiltinAgents } from "./general-agents"
import { maybeCreateKeymakerConfig } from "./keymaker-agent"
import { maybeCreateMorpheusConfig } from "./morpheus-agent"
import { maybeCreateNiobeConfig } from "./niobe-agent"

type AgentSource = AgentFactory | AgentConfig

// oracle is excluded intentionally — built dynamically by buildOracleAgentConfig()
const agentSources: Partial<Record<BuiltinAgentName, AgentSource>> = {
  morpheus: createMorpheusAgent,
  keymaker: createKeymakerAgent,
  merovingian: createMerovingianAgent,
  operator: createOperatorAgent,
  trinity: createTrinityAgent,
  construct: createConstructAgent,
  seraph: createSeraphAgent,
  smith: createSmithAgent,
  niobe: createNiobeAgent as AgentFactory,
  cipher: createCipherAgent,
  sentinel: createSentinelAgent,
  sati: createSatiAgent,
  analyst: createAnalystAgent,
  ...mouseSubagentFactories,
}

/**
 * Metadata for each agent, used to build Morpheus's dynamic prompt sections
 * (Delegation Table, Tool Selection, Key Triggers, etc.)
 */
const agentMetadata: Partial<Record<BuiltinAgentName, AgentPromptMetadata>> = {
  merovingian: MEROVINGIAN_PROMPT_METADATA,
  oracle: ORACLE_PROMPT_METADATA,
  operator: OPERATOR_PROMPT_METADATA,
  trinity: TRINITY_PROMPT_METADATA,
  construct: CONSTRUCT_PROMPT_METADATA,
  seraph: seraphPromptMetadata,
  smith: smithPromptMetadata,
  niobe: niobePromptMetadata,
  cipher: CIPHER_PROMPT_METADATA,
  sentinel: SENTINEL_PROMPT_METADATA,
  analyst: ANALYST_PROMPT_METADATA,
  ...MOUSE_SUBAGENT_PROMPT_METADATA,
}

export async function createBuiltinAgents(
  disabledAgents: string[] = [],
  agentOverrides: AgentOverrides = {},
  directory?: string,
  systemDefaultModel?: string,
  categories?: CategoriesConfig,
  discoveredSkills: BuiltinSkill[] = [],
  customAgentSummaries?: unknown,
  browserProvider?: BrowserAutomationProvider,
  uiSelectedModel?: string,
  disabledSkills?: Set<string>,
  globalModel?: string,
  availableToolNames: string[] = [],
): Promise<Record<string, AgentConfig>> {
  const providerCache = createProviderCacheSnapshot()
  const connectedProviders = providerCache.readConnected()
  const providerModelsConnected = connectedProviders
    ? (providerCache.readProviderModels()?.connected ?? [])
    : []
  const mergedConnectedProviders = Array.from(
    new Set([...(connectedProviders ?? []), ...providerModelsConnected])
  )
  // IMPORTANT: Do NOT call OpenCode client APIs during plugin initialization.
  // This function is called from config handler, and calling client API causes deadlock.
  // See: https://github.com/klpanagi/opencode-matrixx/issues/1301
  const availableModels = await fetchAvailableModels(undefined, {
    connectedProviders: mergedConnectedProviders.length > 0 ? mergedConnectedProviders : undefined,
    providerCacheSnapshot: providerCache,
  })
  const isFirstRunNoCache =
    availableModels.size === 0 && mergedConnectedProviders.length === 0

  const result: Record<string, AgentConfig> = {}

  const mergedCategories = mergeCategories(categories)
  const globalOverrideModel = globalModel

  const availableCategories: AvailableCategory[] = Object.entries(mergedCategories).map(([name]) => ({
    name,
    description: categories?.[name]?.description ?? CATEGORY_DESCRIPTIONS[name] ?? "General tasks",
  }))

  const availableSkills = buildAvailableSkills(discoveredSkills, browserProvider, disabledSkills)

  // Collect general agents first (for availableAgents), but don't add to result yet
  const { pendingAgentConfigs, availableAgents } = collectPendingBuiltinAgents({
    agentSources,
    agentMetadata,
    disabledAgents,
    agentOverrides,
    globalOverrideModel,
    directory,
    systemDefaultModel,
    mergedCategories,
    browserProvider,
    uiSelectedModel,
    availableModels,
    disabledSkills,
  })

  const registeredAgents = parseRegisteredAgentSummaries(customAgentSummaries)
  const builtinAgentNames = new Set(Object.keys(agentSources).map((name) => name.toLowerCase()))
  const disabledAgentNames = new Set(disabledAgents.map((name) => name.toLowerCase()))

  for (const agent of registeredAgents) {
    const lowerName = agent.name.toLowerCase()
    if (builtinAgentNames.has(lowerName)) continue
    if (disabledAgentNames.has(lowerName)) continue
    if (availableAgents.some((availableAgent) => availableAgent.name.toLowerCase() === lowerName)) continue

    availableAgents.push({
      name: agent.name,
      description: agent.description,
      metadata: buildCustomAgentMetadata(agent.name, agent.description),
    })
  }

  const morpheusConfig = maybeCreateMorpheusConfig({
    disabledAgents,
    agentOverrides,
    globalOverrideModel,
    uiSelectedModel,
    availableModels,
    systemDefaultModel,
    isFirstRunNoCache,
    availableAgents,
    availableSkills,
    availableCategories,
    mergedCategories,
    directory,
    userCategories: categories,
    availableToolNames,
    browserProvider,
    disabledSkills,
  })
  if (morpheusConfig) {
    result.morpheus = morpheusConfig
  }

  const keymakerConfig = maybeCreateKeymakerConfig({
    disabledAgents,
    agentOverrides,
    globalOverrideModel,
    availableModels,
    systemDefaultModel,
    isFirstRunNoCache,
    availableAgents,
    availableSkills,
    availableCategories,
    mergedCategories,
    directory,
    availableToolNames,
    browserProvider,
    disabledSkills,
  })
  if (keymakerConfig) {
    result.keymaker = keymakerConfig
  }

  // Add pending agents after morpheus and keymaker to maintain order
  for (const [name, config] of pendingAgentConfigs) {
    result[name] = config
  }

  const niobeConfig = maybeCreateNiobeConfig({
    disabledAgents,
    agentOverrides,
    globalOverrideModel,
    uiSelectedModel,
    availableModels,
    systemDefaultModel,
    availableAgents,
    availableSkills,
    mergedCategories,
    directory,
    userCategories: categories,
    browserProvider,
    disabledSkills,
  })
  if (niobeConfig) {
    result.niobe = niobeConfig
  }

  return result
}
