/// <reference types="bun-types" />
/** V2.7 permission alignment for read-only and web-access agents. */
import { describe, expect, test } from "bun:test"
import { createMerovingianAgent } from "../../src/agents/definitions/merovingian"
import { createOperatorAgent } from "../../src/agents/definitions/operator"
import { createSentinelAgent } from "../../src/agents/definitions/sentinel"
import { createSeraphAgent } from "../../src/agents/definitions/seraph"
import { createTrinityAgent } from "../../src/agents/definitions/trinity"
import type { AgentConfig } from "../../src/agents/shared/agent-config"

function deniedActions(agent: AgentConfig): string[] {
  return (agent.permissions ?? []).filter((rule) => rule.effect === "deny").map((rule) => rule.action)
}

function allowedActions(agent: AgentConfig): string[] {
  return (agent.permissions ?? []).filter((rule) => rule.effect === "allow").map((rule) => rule.action)
}

// Smith is byte-frozen by tests/features/completion-review/task11-locked-decisions.test.ts;
// its execute/opencode_api denies are asserted through applyToolConfig instead.
describe("v2.7.0 read-only agent denies", () => {
  const readOnlyFactories = [
    ["trinity", createTrinityAgent],
    ["merovingian", createMerovingianAgent],
    ["sentinel", createSentinelAgent],
  ] as const

  for (const [name, factory] of readOnlyFactories) {
    test(`${name} denies edit, task, subagent, execute, and opencode_api`, () => {
      //#given the agent factory
      //#when the agent config is built
      const agent = factory("test/model")

      //#then every restricted action is denied with no accidental allow
      const denied = deniedActions(agent)
      const allowed = allowedActions(agent)
      for (const action of ["edit", "task", "subagent", "execute", "opencode_api"]) {
        expect(denied).toContain(action)
      }
      expect(allowed).not.toContain("execute")
      expect(allowed).not.toContain("opencode_api")
    })
  }
})

describe("v2.7.0 operator and seraph web access permissions", () => {
  const webAccessFactories = [
    ["operator", createOperatorAgent],
    ["seraph", createSeraphAgent],
  ] as const

  for (const [name, factory] of webAccessFactories) {
    test(`${name} allows execute and webfetch while denying edit, task, subagent, and opencode_api`, () => {
      //#given the agent factory
      //#when the agent config is built
      const agent = factory("test/model")

      //#then Code Mode fetch access is granted without write or delegation
      const denied = deniedActions(agent)
      const allowed = allowedActions(agent)
      for (const action of ["edit", "task", "subagent", "opencode_api"]) {
        expect(denied).toContain(action)
      }
      expect(allowed).toContain("execute")
      expect(allowed).toContain("webfetch")
      expect(denied).not.toContain("execute")
      expect(denied).not.toContain("webfetch")
    })
  }
})
