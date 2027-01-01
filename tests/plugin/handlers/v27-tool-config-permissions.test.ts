/// <reference types="bun-types" />

/**
 * V2.7 permission alignment for `applyToolConfig`:
 * - `opencode_api` is denied in the global baseline and re-allowed for
 *   morpheus, keymaker and niobe.
 * - When context-mode webfetch enforcement is active, a synthesized
 *   `webfetch` deny is appended as the last rule for every agent.
 */

import { afterEach, describe, expect, test } from "bun:test"
import type { MatrixxConfig } from "../../../src/config/schema"
import { applyToolConfig } from "../../../src/plugin/handlers/tool-config-handler"
import {
  _resetContextModeEnforcementForTesting,
  _setCtxToolsForTesting,
  _setDisciplinePathForTesting,
} from "../../../src/shared/policy/context-mode-enforcement"

const FAKE_PATH = "/nonexistent-fake/AGENTS.md"

type Rule = { action: string; resource?: string; effect: string }

const AGENT_KEYS = [
  "operator",
  "trinity",
  "construct",
  "niobe",
  "morpheus",
  "keymaker",
  "oracle",
  "mouse",
] as const

function run(pluginConfig: unknown, seedAgents?: Record<string, unknown>) {
  const config: Record<string, unknown> = {}
  const agentResult: Record<string, unknown> =
    seedAgents ?? Object.fromEntries(AGENT_KEYS.map((key) => [key, {}]))
  applyToolConfig({
    config,
    pluginConfig: pluginConfig as MatrixxConfig,
    agentResult,
  })
  return { config, agentResult }
}

function rulesOf(agentResult: Record<string, unknown>, name: string): Rule[] {
  return ((agentResult[name] as { permissions?: Rule[] })?.permissions ?? []) as Rule[]
}

function enforceConfig() {
  return { context_mode: { enabled: true, enforce: true, blocked_tools: ["webfetch"] } }
}

describe("opencode_api permission baseline and overrides", () => {
  test("agents without an override receive a baseline deny for opencode_api", () => {
    //#given an agent the override map does not name
    const { agentResult } = run({}, { sentinel: {} })

    //#when the handler applies the baseline
    const rules = rulesOf(agentResult, "sentinel")

    //#then opencode_api is denied and never allowed
    expect(rules.some((r) => r.action === "opencode_api" && r.effect === "deny")).toBe(true)
    expect(rules.some((r) => r.action === "opencode_api" && r.effect === "allow")).toBe(false)
  })

  test("morpheus, keymaker and niobe re-allow opencode_api as the last matching rule", () => {
    //#given the default agent set
    const { agentResult } = run({})

    //#when inspecting each override agent
    for (const name of ["morpheus", "keymaker", "niobe"]) {
      const rules = rulesOf(agentResult, name).filter((r) => r.action === "opencode_api")

      //#then the final opencode_api rule is an allow
      expect(rules.length).toBeGreaterThan(0)
      expect(rules[rules.length - 1]?.effect).toBe("allow")
    }
  })

  test("oracle, operator and trinity do not get an opencode_api allow", () => {
    //#given the default agent set
    const { agentResult } = run({})

    //#when inspecting agents that must stay denied
    for (const name of ["oracle", "operator", "trinity"]) {
      const rules = rulesOf(agentResult, name)

      //#then only the baseline deny is present
      expect(rules.some((r) => r.action === "opencode_api" && r.effect === "deny")).toBe(true)
      expect(rules.some((r) => r.action === "opencode_api" && r.effect === "allow")).toBe(false)
    }
  })

  test("smith receives execute and opencode_api denies via tool config overrides", () => {
    //#given smith's frozen declared permissions
    const { agentResult } = run(
      {},
      {
        smith: {
          permissions: [
            { action: "edit", resource: "*", effect: "deny" },
            { action: "task", resource: "*", effect: "deny" },
            { action: "subagent", resource: "*", effect: "deny" },
          ],
        },
      },
    )
    //#when the handler applies baseline and explicit overrides
    const rules = rulesOf(agentResult, "smith")
    //#then execute and opencode_api are denied without editing smith.ts
    expect(rules.some((r) => r.action === "execute" && r.effect === "deny")).toBe(true)
    expect(rules.some((r) => r.action === "opencode_api" && r.effect === "deny")).toBe(true)
    expect(rules.some((r) => r.action === "opencode_api" && r.effect === "allow")).toBe(false)
  })

  test("a declared opencode_api deny still suppresses the override allow", () => {
    //#given morpheus declaring its own opencode_api deny
    const seedAgents: Record<string, unknown> = Object.fromEntries(
      AGENT_KEYS.map((key) => [key, {}]),
    )
    seedAgents.morpheus = {
      permissions: [{ action: "opencode_api", resource: "*", effect: "deny" }],
    }

    //#when the handler runs
    const { agentResult } = run({}, seedAgents)
    const rules = rulesOf(agentResult, "morpheus")

    //#then the declared deny survives and no allow is appended
    expect(rules.some((r) => r.action === "opencode_api" && r.effect === "allow")).toBe(false)
    expect(rules.some((r) => r.action === "opencode_api" && r.effect === "deny")).toBe(true)
  })
})

describe("synthesized webfetch permission deny", () => {
  afterEach(() => {
    _resetContextModeEnforcementForTesting()
  })

  test("every agent ends with a webfetch deny when context-mode webfetch enforcement is active", () => {
    //#given enforcement active with substitute and ctx tools present
    _setDisciplinePathForTesting(FAKE_PATH)
    _setCtxToolsForTesting(true)

    //#when the handler runs with enforcing context_mode config
    const { agentResult } = run(enforceConfig())

    //#then every agent's permissions array ends with the synthesized deny
    for (const name of Object.keys(agentResult)) {
      const rules = rulesOf(agentResult, name)
      const last = rules[rules.length - 1]
      expect(last).toEqual({ action: "webfetch", resource: "*", effect: "deny" })
    }
  })

  test("no synthesized webfetch deny when enforce is false", () => {
    //#given warn-only context-mode config
    _setDisciplinePathForTesting(FAKE_PATH)
    _setCtxToolsForTesting(true)

    //#when the handler runs with enforce false
    const { agentResult } = run({ context_mode: { enabled: true, enforce: false } })

    //#then no webfetch rule is synthesized for any agent
    for (const name of Object.keys(agentResult)) {
      const rules = rulesOf(agentResult, name)
      expect(rules.some((r) => r.action === "webfetch")).toBe(false)
    }
  })

  test("no synthesized webfetch deny when ctx tools are absent", () => {
    //#given enforce on but ctx tools absent
    _setDisciplinePathForTesting(FAKE_PATH)
    _setCtxToolsForTesting(false)

    //#when the handler runs
    const { agentResult } = run(enforceConfig())

    //#then fail-open — no webfetch deny is appended
    for (const name of Object.keys(agentResult)) {
      const rules = rulesOf(agentResult, name)
      expect(rules.some((r) => r.action === "webfetch")).toBe(false)
    }
  })

  test("no synthesized webfetch deny by default", () => {
    //#given no context_mode config and a working substitute
    _setDisciplinePathForTesting(FAKE_PATH)
    _setCtxToolsForTesting(true)

    //#when the handler runs
    const { agentResult } = run({})

    //#then no webfetch rule is synthesized
    for (const name of Object.keys(agentResult)) {
      const rules = rulesOf(agentResult, name)
      expect(rules.some((r) => r.action === "webfetch")).toBe(false)
    }
  })
})
