/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { BuiltinAgentNameSchema } from "../../../src/config/schema/agent-names"
import { AgentOverridesSchema } from "../../../src/config/schema/agent-overrides"
import { normalizeAgentName } from "../../../src/hooks/runtime-fallback/agent-resolver"

describe("analyst builtin agent name contract", () => {
  test("BuiltinAgentNameSchema accepts analyst", () => {
    //#given
    const name = "analyst"

    //#when
    const parsed = BuiltinAgentNameSchema.safeParse(name)

    //#then
    expect(parsed.success).toBe(true)
    expect(BuiltinAgentNameSchema.options).toContain("analyst")
  })

  test("AgentOverridesSchema accepts analyst override", () => {
    //#given
    const override = { analyst: { model: "anthropic/claude-sonnet-4-6" } }

    //#when
    const parsed = AgentOverridesSchema.safeParse(override)

    //#then
    expect(parsed.success).toBe(true)
  })

  test("runtime-fallback resolver recognizes and normalizes analyst", () => {
    //#given
    const lowercase = "analyst"
    const mixedCase = "Analyst"

    //#when
    const normalizedLowercase = normalizeAgentName(lowercase)
    const normalizedMixedCase = normalizeAgentName(mixedCase)

    //#then
    expect(normalizedLowercase).toBe("analyst")
    expect(normalizedMixedCase).toBe("analyst")
  })
})
