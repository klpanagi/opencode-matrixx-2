/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import {
  applyAgentToolAllowlist,
  DEFAULT_TOOL_ALLOWLIST,
} from "../../../src/plugin/handlers/agent-tool-allowlist"

function toolsOf(agentResult: Record<string, unknown>, name: string): Record<string, boolean> {
  return (agentResult[name] as { tools: Record<string, boolean> }).tools
}

describe("pilot per-agent tool allowlists (TODO-2)", () => {
  test("unset fills pilot defaults", () => {
    //#given
    const agentResult: Record<string, unknown> = {
      trinity: {},
      operator: {},
      oracle: {},
    }

    //#when
    applyAgentToolAllowlist({ agentResult, pluginConfig: {} })

    //#then
    for (const name of ["trinity", "operator", "oracle"] as const) {
      const defaults = DEFAULT_TOOL_ALLOWLIST[name]
      const tools = toolsOf(agentResult, name)
      for (const [tool, value] of Object.entries(defaults)) {
        expect(tools[tool]).toBe(value)
      }
    }
  })

  test("user false preserved (never overwrite)", () => {
    //#given
    const firstDefaultKey = Object.keys(DEFAULT_TOOL_ALLOWLIST.trinity)[0] as string
    const agentResult: Record<string, unknown> = {
      trinity: { tools: { [firstDefaultKey]: false } },
    }

    //#when
    applyAgentToolAllowlist({ agentResult, pluginConfig: {} })

    //#then
    expect(toolsOf(agentResult, "trinity")[firstDefaultKey]).toBe(false)
  })

  test("global disabled_tools deny wins last", () => {
    //#given
    const firstDefaultKey = Object.keys(DEFAULT_TOOL_ALLOWLIST.operator)[0] as string
    const agentResult: Record<string, unknown> = { operator: {} }

    //#when
    applyAgentToolAllowlist({
      agentResult,
      pluginConfig: { disabled_tools: [firstDefaultKey] },
    })

    //#then
    expect(toolsOf(agentResult, "operator")[firstDefaultKey]).toBe(false)
  })

  test("non-pilot agents untouched", () => {
    //#given
    const agentResult: Record<string, unknown> = { morpheus: {} }

    //#when
    applyAgentToolAllowlist({ agentResult, pluginConfig: {} })

    //#then
    expect((agentResult.morpheus as Record<string, unknown>).tools).toBeUndefined()
  })
})

describe("v2.7.0 allowlist defaults", () => {
  test("operator enables execute and drops webfetch", () => {
    //#given the operator allowlist defaults
    const defaults = DEFAULT_TOOL_ALLOWLIST.operator

    //#when checking web access entries
    //#then execute and websearch are enabled and webfetch is absent
    expect(defaults.execute).toBe(true)
    expect(defaults.websearch).toBe(true)
    expect("webfetch" in defaults).toBe(false)
  })

  test("trinity disables execute explicitly", () => {
    //#given the trinity allowlist defaults
    const defaults = DEFAULT_TOOL_ALLOWLIST.trinity

    //#when checking the execute entry
    //#then it is explicitly false and webfetch is absent
    expect(defaults.execute).toBe(false)
    expect("webfetch" in defaults).toBe(false)
  })

  test("oracle defaults are unchanged and omit execute", () => {
    //#given the oracle allowlist defaults
    const defaults = DEFAULT_TOOL_ALLOWLIST.oracle

    //#when checking the execute entry
    //#then it is absent like before
    expect("execute" in defaults).toBe(false)
  })

  test("disabled_tools forces execute false for operator", () => {
    //#given an operator agent result and disabled execute
    const agentResult: Record<string, unknown> = { operator: {} }

    //#when the allowlist applies
    applyAgentToolAllowlist({
      agentResult,
      pluginConfig: { disabled_tools: ["execute"] },
    })

    //#then disabled_tools wins last
    expect(toolsOf(agentResult, "operator").execute).toBe(false)
  })
})
