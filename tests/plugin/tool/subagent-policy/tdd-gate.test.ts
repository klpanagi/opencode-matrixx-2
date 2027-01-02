/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import type { MatrixxConfig } from "../../../../src/config"
import {
  applySubagentPolicy,
  applyTddGate,
  codeWritingCategoryForAgent,
  SubagentPolicyError,
  TDD_REQUIRED_ERROR_CODE,
} from "../../../../src/plugin/tool/subagent-policy/index"
import { buildSubagentPolicyDeps } from "../../../../src/plugin/tool/subagent-policy/wiring"
import {
  CODE_WRITING_CATEGORIES,
  isCodeWritingCategory,
} from "../../../../src/shared/subagent/delegation-constants"

function subagentInput() {
  return { tool: "subagent", sessionID: "ses_parent", callID: "call_1" }
}

function noEnforcement() {
  return { content: undefined, error: null }
}

describe("code-writing categories (issue #127)", () => {
  test("CODE_WRITING_CATEGORIES lists the 7 code-writing Mouse categories", () => {
    //#given the canonical category list
    //#when
    const categories = [...CODE_WRITING_CATEGORIES]

    //#then all 7 are code-writing and transmission is not
    expect(categories).toEqual([
      "construct",
      "source",
      "rabbit-hole",
      "glitch",
      "bullet-time",
      "blue-pill",
      "the-one",
    ])
    for (const category of categories) {
      expect(isCodeWritingCategory(category)).toBe(true)
    }
    expect(isCodeWritingCategory("transmission")).toBe(false)
    expect(isCodeWritingCategory(undefined)).toBe(false)
  })

  test("codeWritingCategoryForAgent resolves mouse-* ids and plain category names", () => {
    //#given real target shapes
    //#when / #then
    expect(codeWritingCategoryForAgent("mouse-source")).toBe("source")
    expect(codeWritingCategoryForAgent("mouse-construct")).toBe("construct")
    expect(codeWritingCategoryForAgent("source")).toBe("source")
    expect(codeWritingCategoryForAgent("construct")).toBe("construct")
    expect(codeWritingCategoryForAgent("mouse-transmission")).toBeUndefined()
    expect(codeWritingCategoryForAgent("transmission")).toBeUndefined()
    expect(codeWritingCategoryForAgent("trinity")).toBeUndefined()
    expect(codeWritingCategoryForAgent("plan")).toBeUndefined()
    expect(codeWritingCategoryForAgent("oracle")).toBeUndefined()
    expect(codeWritingCategoryForAgent("morpheus")).toBeUndefined()
    expect(codeWritingCategoryForAgent("mouse")).toBeUndefined()
    expect(codeWritingCategoryForAgent(undefined)).toBeUndefined()
  })
})

describe("applyTddGate failClosed (default)", () => {
  test("denies a code-writing call missing tdd-enforcer with tdd_required + remediation", () => {
    //#given a code-writing subagent call without tdd-enforcer in load_skills
    const args: Record<string, unknown> = {
      agent: "mouse-source",
      description: "d",
      prompt: "implement the feature",
      load_skills: ["git-master"],
    }
    const before = structuredClone(args)
    let thrown: unknown

    //#when the policy runs
    try {
      applySubagentPolicy(subagentInput(), { args })
    } catch (error) {
      thrown = error
    }

    //#then it fails closed before spawn with structured remediation and no mutation
    expect(thrown).toBeInstanceOf(SubagentPolicyError)
    const denied = thrown as SubagentPolicyError
    expect(denied.code).toBe("tdd_required")
    expect(denied.error).toBe(TDD_REQUIRED_ERROR_CODE)
    expect(denied.remediation).toEqual({ load_skills: ["tdd-enforcer"] })
    expect(denied.message).toContain("tdd_required")
    expect(denied.message).toContain("tdd-enforcer")
    expect(args).toEqual(before)
  })

  test("denies a code-writing call with no load_skills key at all", () => {
    //#given
    const args: Record<string, unknown> = { agent: "mouse-construct", prompt: "build the UI" }

    //#when / #then
    expect(() => applySubagentPolicy(subagentInput(), { args })).toThrow("tdd_required")
  })

  test("every code-writing Mouse category is gated", () => {
    //#given all 7 code-writing categories
    for (const category of CODE_WRITING_CATEGORIES) {
      //#when / #then
      expect(() =>
        applySubagentPolicy(subagentInput(), { args: { agent: `mouse-${category}`, prompt: "do work" } }),
      ).toThrow("tdd_required")
    }
  })

  test("plain code-writing category names are gated too", () => {
    //#given
    for (const category of ["source", "construct"]) {
      //#when / #then
      expect(() =>
        applySubagentPolicy(subagentInput(), { args: { agent: category, prompt: "do work" } }),
      ).toThrow("tdd_required")
    }
  })

  test("allows a code-writing call that already includes tdd-enforcer", () => {
    //#given
    const args: Record<string, unknown> = {
      agent: "mouse-construct",
      description: "d",
      prompt: "fix typo",
      load_skills: ["tdd-enforcer"],
    }

    //#when
    applySubagentPolicy(subagentInput(), { args }, {
      skillResolver: () => ({ content: "<TDD/>", error: null }),
      enforcementResolver: noEnforcement,
    })

    //#then
    expect(args.prompt).toBe("<matrixx-skill-content>\n<TDD/>\n</matrixx-skill-content>\n\nfix typo")
    expect(args).not.toHaveProperty("load_skills")
  })

  test("non-code targets are ungated (transmission, read-only, plan, orchestrator)", () => {
    //#given
    const agents = [
      "mouse-transmission",
      "transmission",
      "trinity",
      "explore",
      "operator",
      "plan",
      "oracle",
      "morpheus",
      "keymaker",
      "niobe",
      "sati",
      "mouse",
    ]

    //#when / #then
    for (const agent of agents) {
      const args: Record<string, unknown> = { agent, prompt: "summarize" }
      expect(() =>
        applySubagentPolicy(subagentInput(), { args }, { enforcementResolver: noEnforcement }),
      ).not.toThrow()
      expect(args).toEqual({ agent, prompt: "summarize" })
    }
  })

  test("deps.tddEnabled=false bypasses the gate", () => {
    //#given
    const args: Record<string, unknown> = { agent: "mouse-source", prompt: "do work" }

    //#when
    expect(() => applySubagentPolicy(subagentInput(), { args }, { tddEnabled: false })).not.toThrow()

    //#then
    expect(args.prompt).toBe("do work")
  })
})

describe("applyTddGate autoAppend mode", () => {
  test("prepends tdd-enforcer to load_skills so skill-prepend injects it", () => {
    //#given
    const seen: string[][] = []
    const args: Record<string, unknown> = {
      agent: "mouse-construct",
      description: "d",
      prompt: "build the UI",
      load_skills: ["git-master"],
    }

    //#when
    applySubagentPolicy(subagentInput(), { args }, {
      enforcementMode: "autoAppend",
      skillResolver: (skills) => {
        seen.push(skills)
        return {
          content: skills.map((skill) => `<${skill}/>`).join("\n\n"),
          error: null,
        }
      },
      enforcementResolver: noEnforcement,
    })

    //#then
    expect(seen).toEqual([["git-master", "tdd-enforcer"]])
    expect(args.prompt).toBe("<matrixx-skill-content>\n<git-master/>\n\n<tdd-enforcer/>\n</matrixx-skill-content>\n\nbuild the UI")
    expect(args).not.toHaveProperty("load_skills")
  })

  test("does not duplicate tdd-enforcer when it is already present", () => {
    //#given
    let seen: string[] = []
    const args: Record<string, unknown> = {
      agent: "mouse-construct",
      prompt: "build the UI",
      load_skills: ["tdd-enforcer"],
    }

    //#when
    applySubagentPolicy(subagentInput(), { args }, {
      enforcementMode: "autoAppend",
      skillResolver: (skills) => {
        seen = skills
        return { content: undefined, error: null }
      },
      enforcementResolver: noEnforcement,
    })

    //#then
    expect(seen).toEqual(["tdd-enforcer"])
  })

  test("applyTddGate returns true only when it appends", () => {
    //#given
    const missing: Record<string, unknown> = { agent: "mouse-source", prompt: "do work" }
    const present: Record<string, unknown> = {
      agent: "mouse-source",
      prompt: "do work",
      load_skills: ["tdd-enforcer"],
    }

    //#when / #then
    expect(applyTddGate(missing, { mode: "autoAppend" })).toBe(true)
    expect(missing.load_skills).toEqual(["tdd-enforcer"])
    expect(applyTddGate(present, { mode: "autoAppend" })).toBe(false)
    expect(present.load_skills).toEqual(["tdd-enforcer"])
  })
})

describe("TDD gate wiring from plugin config", () => {
  test("absent tdd_enforcer default-enables the gate and defaults to failClosed", () => {
    //#given an empty config (tdd_enforcer and softwareDevEnforcement absent)
    const deps = buildSubagentPolicyDeps({} as MatrixxConfig)

    //#when / #then
    expect(deps.tddEnabled).toBe(true)
    expect(deps.enforcementMode).toBe("failClosed")
    expect(() =>
      applySubagentPolicy(subagentInput(), { args: { agent: "mouse-construct", prompt: "do work" } }, deps),
    ).toThrow("tdd_required")
  })

  test("explicit tdd_enforcer.enabled=false opts out of the gate", () => {
    //#given
    const deps = buildSubagentPolicyDeps({ tdd_enforcer: { enabled: false } } as MatrixxConfig)
    const args: Record<string, unknown> = { agent: "mouse-construct", prompt: "do work" }

    //#when
    applySubagentPolicy(subagentInput(), { args }, { ...deps, enforcementResolver: noEnforcement })

    //#then
    expect(deps.tddEnabled).toBe(false)
    expect(args.prompt).toBe("do work")
  })

  test("softwareDevEnforcement.mode=autoAppend flows into the gate", () => {
    //#given
    const deps = buildSubagentPolicyDeps({
      softwareDevEnforcement: { mode: "autoAppend" },
    } as unknown as MatrixxConfig)
    const args: Record<string, unknown> = { agent: "mouse-construct", prompt: "do work" }
    const seen: string[][] = []

    //#when
    applySubagentPolicy(subagentInput(), { args }, {
      ...deps,
      skillResolver: (skills) => {
        seen.push(skills)
        return { content: "<TDD/>", error: null }
      },
      enforcementResolver: noEnforcement,
    })

    //#then
    expect(deps.enforcementMode).toBe("autoAppend")
    expect(seen).toEqual([["tdd-enforcer"]])
    expect(args.prompt).toBe("<matrixx-skill-content>\n<TDD/>\n</matrixx-skill-content>\n\ndo work")
  })
})
