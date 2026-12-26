import { describe, expect, test } from "bun:test"
import { createAnalystAgent, ANALYST_PROMPT_METADATA, ANALYST_SYSTEM_PROMPT } from "../../../src/agents/definitions/analyst"
import { parseModelRef } from "../../../src/agents/shared/agent-config"

const MUST_CONTAIN_ANCHORS = [
  "UNAVAILABLE",
  "z = 1.96",
  "total_positive / (total_positive + total_negative)",
  "Wilson",
  "discountDepth",
  "historicalLowRatio",
  "costPerQHour",
  "qualityAdjustedPrice",
  "0-9",
  "cheapestPriceEver",
  "appdetails?appids=",
  "featuredcategories",
  "storesearch",
  "appreviews/",
  "ISteamUserStats/GetNumberOfCurrentPlayers",
  "cheapshark.com/api/1.0/deals",
  "User-Agent",
  "What would change the verdict",
  "unmeasured",
  "retrieved_at",
  "falsifiable",
]

const MUST_NOT_CONTAIN_TOKENS = [
  "Context Discipline",
  "plan_read",
  "useTaskSystem",
  "todowrite",
  "todoread",
  "TodoWrite",
]

describe("createAnalystAgent", () => {
  //#given a Claude model
  //#when creating the agent
  //#then it should return valid config with thinking enabled
  test("returns AgentConfig with thinking for Claude models", () => {
    const model = "anthropic/claude-sonnet-4-6"

    const config = createAnalystAgent(model)

    expect(config.mode).toBe("all")
    expect(config.model).toEqual(parseModelRef(model))
    expect(config.request?.body?.temperature).toBe(0.1)
    expect(config.system).toBe(ANALYST_SYSTEM_PROMPT)
    expect(config.description).toBeTruthy()
    expect(config.description?.endsWith("(Analyst - Matrixx)")).toBe(true)
    expect(config.request?.body?.thinking).toEqual({ type: "enabled", budgetTokens: 8000 })
    expect(config.request?.body?.reasoningEffort).toBeUndefined()
  })

  //#given a GPT model
  //#when creating the agent
  //#then it should return config with reasoningEffort and no thinking
  test("returns AgentConfig with reasoningEffort for GPT models", () => {
    const model = "openai/gpt-5.2"

    const config = createAnalystAgent(model)

    expect(config.request?.body?.reasoningEffort).toBe("medium")
    expect(config.request?.body?.textVerbosity).toBe("high")
    expect(config.request?.body?.thinking).toBeUndefined()
  })

  //#given the factory function
  //#when checking static mode
  //#then it should be "all"
  test("has all mode", () => {
    expect(createAnalystAgent.mode).toBe("all")
  })

  //#given a model
  //#when creating the agent
  //#then it should deny edit and task with no allow rules for either
  test("denies edit and task without allowing them", () => {
    const config = createAnalystAgent("anthropic/claude-sonnet-4-6")

    expect(config.permissions).toBeDefined()
    expect(
      config.permissions?.some((r) => r.action === "edit" && r.effect === "deny"),
    ).toBe(true)
    expect(
      config.permissions?.some((r) => r.action === "task" && r.effect === "deny"),
    ).toBe(true)
    expect(
      config.permissions?.some(
        (r) => (r.action === "edit" || r.action === "task") && r.effect === "allow",
      ),
    ).toBe(false)
  })
})

describe("ANALYST_PROMPT_METADATA", () => {
  //#given the metadata
  //#then it should have specialist category, expensive cost, and alias
  test("has correct category, cost, and promptAlias", () => {
    expect(ANALYST_PROMPT_METADATA.category).toBe("specialist")
    expect(ANALYST_PROMPT_METADATA.cost).toBe("EXPENSIVE")
    expect(ANALYST_PROMPT_METADATA.promptAlias).toBe("Analyst")
  })

  //#given the metadata
  //#then it should have an analyst keyTrigger and non-empty lists
  test("has analyst keyTrigger and non-empty triggers/useWhen/avoidWhen", () => {
    const keyTrigger = ANALYST_PROMPT_METADATA.keyTrigger ?? ""
    expect(keyTrigger.length).toBeGreaterThan(0)
    expect(keyTrigger.toLowerCase()).toContain("analyst")
    expect(ANALYST_PROMPT_METADATA.triggers.length).toBeGreaterThan(0)
    expect(ANALYST_PROMPT_METADATA.useWhen?.length).toBeGreaterThan(0)
    expect(ANALYST_PROMPT_METADATA.avoidWhen?.length).toBeGreaterThan(0)
  })
})

describe("ANALYST_SYSTEM_PROMPT", () => {
  //#given the prompt
  //#then it should contain every required evidence anchor
  test("contains all MUST-CONTAIN anchors", () => {
    for (const anchor of MUST_CONTAIN_ANCHORS) {
      expect(ANALYST_SYSTEM_PROMPT).toContain(anchor)
    }
  })

  //#given the prompt
  //#then it should be free of forbidden tokens
  test("contains no MUST-NOT-CONTAIN tokens", () => {
    for (const token of MUST_NOT_CONTAIN_TOKENS) {
      expect(ANALYST_SYSTEM_PROMPT).not.toContain(token)
    }
  })
})
