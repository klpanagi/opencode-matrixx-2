/// <reference types="bun-types" />

import { describe, expect, spyOn, test } from "bun:test"
import { ANALYST_PROMPT_METADATA } from "../../../src/agents/definitions/analyst"
import { createBuiltinAgents } from "../../../src/agents/registry"
import * as shared from "../../../src/shared"
import { AGENT_MODEL_REQUIREMENTS } from "../../../src/shared/model/model-requirements"
import { getAgentToolRestrictions } from "../../../src/shared/tool/agent-tool-restrictions"

const TEST_DEFAULT_MODEL = "anthropic/claude-opus-4-6"
const FETCH_MODELS = new Set([
  "anthropic/claude-sonnet-4-6",
  "anthropic/claude-opus-4-6",
])

describe("analyst registry wiring", () => {
  test("model requirements define analyst with the sentinel-shaped fallback chain", () => {
    //#given the exported agent model requirements map
    const requirement = AGENT_MODEL_REQUIREMENTS.analyst

    //#then analyst uses claude-sonnet-4-6 first, then claude-opus-4-6 with max variant
    expect(requirement).toBeDefined()
    expect(requirement.fallbackChain).toHaveLength(2)
    expect(requirement.fallbackChain[0].providers).toContain("anthropic")
    expect(requirement.fallbackChain[0].model).toBe("claude-sonnet-4-6")
    expect(requirement.fallbackChain[0].variant).toBeUndefined()
    expect(requirement.fallbackChain[1].providers).toContain("anthropic")
    expect(requirement.fallbackChain[1].model).toBe("claude-opus-4-6")
    expect(requirement.fallbackChain[1].variant).toBe("max")
  })

  test("builtin registry registers analyst in all mode resolving to anthropic/claude-sonnet-4-6", async () => {
    //#given available models covering the analyst fallback chain
    const fetchSpy = spyOn(shared, "fetchAvailableModels").mockResolvedValue(FETCH_MODELS)

    try {
      //#when builtin agents are composed with defaults
      const agents = await createBuiltinAgents([], {}, undefined, TEST_DEFAULT_MODEL)

      //#then analyst is registered in all mode with the first fallback model
      expect(agents.analyst).toBeDefined()
      expect(agents.analyst.mode).toBe("all")
      expect(agents.analyst.model).toEqual(
        expect.objectContaining({ providerID: "anthropic", id: "claude-sonnet-4-6" }),
      )
    } finally {
      fetchSpy.mockRestore()
    }
  })

  test("availableAgents carries analyst prompt metadata into the Morpheus delegation table", async () => {
    //#given registry composition with defaults
    const fetchSpy = spyOn(shared, "fetchAvailableModels").mockResolvedValue(FETCH_MODELS)

    try {
      //#when builtin agents are composed
      const agents = await createBuiltinAgents([], {}, undefined, TEST_DEFAULT_MODEL)

      //#then morpheus prompt renders analyst's delegation rows and key trigger
      const morpheusPrompt = agents.morpheus.system as string
      for (const trigger of ANALYST_PROMPT_METADATA.triggers) {
        expect(morpheusPrompt).toContain(`| ${trigger.domain} | \`analyst\` | ${trigger.trigger} |`)
      }
      expect(morpheusPrompt).toContain(ANALYST_PROMPT_METADATA.keyTrigger as string)
    } finally {
      fetchSpy.mockRestore()
    }
  })

  test("analyst is not in AGENT_RESTRICTIONS (permissions denyActions only)", () => {
    //#given the tool-restriction lookup
    //#when queried for analyst
    //#then no tool-level restriction entry exists
    expect(getAgentToolRestrictions("analyst")).toEqual({})
  })
})
