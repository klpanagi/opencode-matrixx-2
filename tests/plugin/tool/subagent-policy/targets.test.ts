/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { mouseCategoryFor } from "../../../../src/plugin/tool/subagent-policy/complexity-rewrite"
import { resolveEnforcementTarget } from "../../../../src/plugin/tool/subagent-policy/enforcement"
import {
  isSoftwareDevExecutorTarget,
  isSoftwareDevOrchestratorTarget,
} from "../../../../src/shared/software-dev-enforcement/targets"
import { CODE_WRITING_CATEGORIES } from "../../../../src/shared/subagent/delegation-constants"

describe("software-dev enforcement target resolution", () => {
  test("default orchestrators are morpheus + niobe only", () => {
    //#given the default orchestrator set (morpheus + niobe)
    //#when each candidate is classified
    //#then only morpheus and niobe resolve as orchestrators
    expect(isSoftwareDevOrchestratorTarget("morpheus")).toBe(true)
    expect(isSoftwareDevOrchestratorTarget("niobe")).toBe(true)
    expect(isSoftwareDevOrchestratorTarget("keymaker")).toBe(false)
    expect(isSoftwareDevOrchestratorTarget("oracle")).toBe(false)
    expect(resolveEnforcementTarget("morpheus")).toEqual({
      target: "morpheus",
      kind: "orchestrator",
    })
    expect(resolveEnforcementTarget("niobe")).toEqual({ target: "niobe", kind: "orchestrator" })
    expect(resolveEnforcementTarget("keymaker")).toBeUndefined()
    expect(resolveEnforcementTarget("oracle")).toBeUndefined()
  })

  test("config orchestrators override redefines the orchestrator set", () => {
    //#given a narrowed orchestrator config
    //#when classified
    //#then the override wins and non-listed agents are untargeted
    expect(resolveEnforcementTarget("oracle", { orchestrators: ["oracle"] })).toEqual({
      target: "oracle",
      kind: "orchestrator",
    })
    expect(resolveEnforcementTarget("morpheus", { orchestrators: ["oracle"] })).toBeUndefined()
  })

  test("executor targets resolve mouse-* via mouseCategoryFor for all 7 code-writing categories", () => {
    //#given every code-writing Mouse category
    for (const category of CODE_WRITING_CATEGORIES) {
      //#when the worker id is resolved through mouseCategoryFor
      const agent = `mouse-${category}`

      //#then it is a real executor target with the matching category
      expect(mouseCategoryFor(agent)).toBe(category)
      expect(isSoftwareDevExecutorTarget(agent)).toBe(true)
      expect(resolveEnforcementTarget(agent)).toEqual({
        target: agent,
        category,
        kind: "executor",
      })
    }
  })

  test("sati maps to the construct executor category", () => {
    //#given the sati frontend specialist
    //#when classified
    //#then it is an executor target with category construct
    expect(isSoftwareDevExecutorTarget("sati")).toBe(true)
    expect(resolveEnforcementTarget("sati")).toEqual({
      target: "sati",
      category: "construct",
      kind: "executor",
    })
  })

  test("read-only, plan, orchestrator, plain mouse and transmission targets stay untargeted", () => {
    //#given non-executor/non-orchestrator agent names
    const untargeted = [
      "trinity",
      "operator",
      "seraph",
      "smith",
      "merovingian",
      "sentinel",
      "explore",
      "oracle",
      "keymaker",
      "plan",
      "mouse",
      "mouse-transmission",
      "transmission",
    ]

    //#when / #then
    for (const agent of untargeted) {
      expect(isSoftwareDevOrchestratorTarget(agent)).toBe(false)
      expect(isSoftwareDevExecutorTarget(agent)).toBe(false)
      expect(resolveEnforcementTarget(agent)).toBeUndefined()
    }
  })
})
