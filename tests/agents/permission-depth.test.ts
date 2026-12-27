/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { MatrixxConfig } from "../../src/config"
import { createMerovingianAgent } from "../../src/agents/definitions/merovingian"
import { createMouseAgentWithOverrides } from "../../src/agents/definitions/mouse/agent"
import {
  MOUSE_SUBAGENT_IDS,
  mouseSubagentFactories,
} from "../../src/agents/definitions/mouse-subagents"
import { createOperatorAgent } from "../../src/agents/definitions/operator"
import { createSentinelAgent } from "../../src/agents/definitions/sentinel"
import { createSeraphAgent } from "../../src/agents/definitions/seraph"
import { createSmithAgent } from "../../src/agents/definitions/smith"
import { createTrinityAgent } from "../../src/agents/definitions/trinity"
import { applyToolConfig } from "../../src/plugin/handlers/tool-config-handler"

const MODEL = "anthropic/claude-sonnet-4-5"
const SRC_ROOT = join(import.meta.dir, "../../src")

type Rule = { action: string; resource: string; effect: "allow" | "deny" | "ask" }

/** OpenCode 2.x rulesets are last-match-wins. */
function effectiveEffect(rules: readonly Rule[], action: string): Rule["effect"] | undefined {
  let effect: Rule["effect"] | undefined
  for (const rule of rules) {
    if (rule.action === action || rule.action === "*") {
      effect = rule.effect
    }
  }
  return effect
}

const READ_ONLY_AGENT_FACTORIES = [
  ["trinity", createTrinityAgent],
  ["operator", createOperatorAgent],
  ["seraph", createSeraphAgent],
  ["smith", createSmithAgent],
  ["merovingian", createMerovingianAgent],
  ["sentinel", createSentinelAgent],
] as const

describe("static depth permissions", () => {
  test("the six read-only agents deny edit, task, and subagent", () => {
    //#given the six read-only specialist factories
    expect(READ_ONLY_AGENT_FACTORIES).toHaveLength(6)

    //#when each agent is built
    for (const [name, create] of READ_ONLY_AGENT_FACTORIES) {
      const agent = create(MODEL)
      const rules = (agent.permissions ?? []) as Rule[]

      //#then edit, task, and subagent are all denied
      for (const action of ["edit", "task", "subagent"] as const) {
        expect(`${name}:${action}:${effectiveEffect(rules, action)}`).toBe(`${name}:${action}:deny`)
      }
    }
  })

  test("mouse denies task and subagent in its own factory permissions", () => {
    //#given the mouse agent factory
    const mouse = createMouseAgentWithOverrides(undefined, MODEL)
    const rules = (mouse.permissions ?? []) as Rule[]

    //#when its rules are evaluated
    //#then both delegation channels are denied
    expect(effectiveEffect(rules, "task")).toBe("deny")
    expect(effectiveEffect(rules, "subagent")).toBe("deny")
  })

  test("mouse and all 8 mouse-* workers deny task/subagent while keeping task_* tracking", () => {
    //#given production-shaped agents for mouse plus the 8 workers
    const agentResult: Record<string, unknown> = {
      mouse: createMouseAgentWithOverrides(undefined, MODEL),
    }
    for (const id of MOUSE_SUBAGENT_IDS) {
      agentResult[id] = mouseSubagentFactories[id](MODEL)
    }

    //#when the tool-config handler fills permissions
    applyToolConfig({ config: {}, pluginConfig: {} as MatrixxConfig, agentResult })

    //#then every worker denies delegation but retains task-store tracking
    for (const id of ["mouse", ...MOUSE_SUBAGENT_IDS]) {
      const agent = agentResult[id] as { permissions?: Rule[] } | undefined
      const rules = (agent?.permissions ?? []) as Rule[]
      expect(`${id}:task:${effectiveEffect(rules, "task")}`).toBe(`${id}:task:deny`)
      expect(`${id}:subagent:${effectiveEffect(rules, "subagent")}`).toBe(`${id}:subagent:deny`)
      expect(`${id}:task_*:${effectiveEffect(rules, "task_*")}`).toBe(`${id}:task_*:allow`)
    }
  })

  test("the dead depth modules are deleted and unreferenced by shared barrels", () => {
    //#given the src tree
    //#when probing deleted modules and barrel files
    const depthModule = ["nested", "depth.ts"].join("-")
    const restrictionModule = ["agent", "tool", "restrictions.ts"].join("-")
    const restrictionSlug = ["agent", "tool", "restrictions"].join("-")
    const nestedDepth = join(SRC_ROOT, "shared/subagent", depthModule)
    const toolRestrictions = join(SRC_ROOT, "shared/tool", restrictionModule)
    const sharedBarrel = readFileSync(join(SRC_ROOT, "shared/index.ts"), "utf-8")
    const toolBarrel = readFileSync(join(SRC_ROOT, "shared/tool/index.ts"), "utf-8")

    //#then neither module exists and no barrel re-exports them
    expect(existsSync(nestedDepth)).toBe(false)
    expect(existsSync(toolRestrictions)).toBe(false)
    expect(sharedBarrel).not.toContain(restrictionSlug)
    expect(toolBarrel).not.toContain(restrictionSlug)
  })
})
