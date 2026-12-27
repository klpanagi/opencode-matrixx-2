/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import {
  applySubagentEnforcement,
  SUBAGENT_POLICY_BLOCKED_ERROR_CODE,
  SubagentPolicyError,
} from "../../../../src/plugin/tool/subagent-policy/enforcement"
import { SOFTWARE_DEV_ENFORCEMENT_MARKER } from "../../../../src/shared/software-dev-enforcement/constants"

interface ResolverCall {
  agent: string | undefined
  category: string | undefined
  skills: string[]
  options: unknown
}

function fakeEnforcement(content: string | undefined, error: string | null = null) {
  const calls: ResolverCall[] = []
  const resolver = (
    agent: string | undefined,
    category: string | undefined,
    skills: string[],
    options: unknown,
  ) => {
    calls.push({ agent, category, skills, options })
    return { content, error }
  }
  return { resolver, calls }
}

const CODE_PROMPT = "Implement the failing test for src/foo.ts then refactor."

describe("applySubagentEnforcement targets", () => {
  test("morpheus orchestrator gets enforcement prepended with no code-prompt guard", () => {
    //#given an orchestrator delegation with a plain planning prompt
    const args: Record<string, unknown> = { agent: "morpheus", prompt: "plan the work" }
    const { resolver, calls } = fakeEnforcement("<ENF/>")

    //#when
    const applied = applySubagentEnforcement(args, [], { resolver })

    //#then the full-template path runs regardless of prompt shape
    expect(applied).toBe(true)
    expect(args.prompt).toBe(
      `<system-reminder>${SOFTWARE_DEV_ENFORCEMENT_MARKER}\n<ENF/></system-reminder>\nplan the work`,
    )
    expect(calls).toHaveLength(1)
    expect(calls[0].agent).toBe("morpheus")
    expect(calls[0].category).toBeUndefined()
  })

  test("niobe is an orchestrator target; keymaker and oracle are not", () => {
    //#given
    const niobe: Record<string, unknown> = { agent: "niobe", prompt: "plan the work" }
    const keymaker: Record<string, unknown> = { agent: "keymaker", prompt: "plan the work" }
    const oracle: Record<string, unknown> = { agent: "oracle", prompt: "plan the work" }

    //#when
    const niobeApplied = applySubagentEnforcement(niobe, [], { resolver: fakeEnforcement("<ENF/>").resolver })
    const keymakerApplied = applySubagentEnforcement(keymaker, [], {
      resolver: fakeEnforcement("<ENF/>").resolver,
    })
    const oracleApplied = applySubagentEnforcement(oracle, [], {
      resolver: fakeEnforcement("<ENF/>").resolver,
    })

    //#then
    expect(niobeApplied).toBe(true)
    expect(keymakerApplied).toBe(false)
    expect(oracleApplied).toBe(false)
    expect(keymaker.prompt).toBe("plan the work")
    expect(oracle.prompt).toBe("plan the work")
  })

  test("mouse-source code prompt resolves to the source executor target", () => {
    //#given
    const args: Record<string, unknown> = { agent: "mouse-source", prompt: CODE_PROMPT }
    const { resolver, calls } = fakeEnforcement("<ENF/>")

    //#when
    const applied = applySubagentEnforcement(args, [], { resolver })

    //#then
    expect(applied).toBe(true)
    expect(calls[0].agent).toBe("mouse-source")
    expect(calls[0].category).toBe("source")
    expect(args.prompt).toBe(
      `<system-reminder>${SOFTWARE_DEV_ENFORCEMENT_MARKER}\n<ENF/></system-reminder>\n${CODE_PROMPT}`,
    )
  })

  test("mouse-construct code prompt resolves to the construct executor target", () => {
    //#given
    const args: Record<string, unknown> = { agent: "mouse-construct", prompt: CODE_PROMPT }
    const { resolver, calls } = fakeEnforcement("<ENF/>")

    //#when
    const applied = applySubagentEnforcement(args, [], { resolver })

    //#then
    expect(applied).toBe(true)
    expect(calls[0].category).toBe("construct")
  })

  test("sati maps to the construct executor target", () => {
    //#given
    const args: Record<string, unknown> = { agent: "sati", prompt: CODE_PROMPT }
    const { resolver, calls } = fakeEnforcement("<ENF/>")

    //#when
    const applied = applySubagentEnforcement(args, [], { resolver })

    //#then
    expect(applied).toBe(true)
    expect(calls[0].agent).toBe("sati")
    expect(calls[0].category).toBe("construct")
  })

  test("non-code prompt is untouched for executors (isCodeWritingPrompt gate)", () => {
    //#given
    const args: Record<string, unknown> = {
      agent: "mouse-source",
      prompt: "Summarize the quarterly report highlights.",
    }
    const { resolver, calls } = fakeEnforcement("<ENF/>")

    //#when
    const applied = applySubagentEnforcement(args, [], { resolver })

    //#then
    expect(applied).toBe(false)
    expect(calls).toHaveLength(0)
    expect(args.prompt).toBe("Summarize the quarterly report highlights.")
  })

  test("non-code-writing worker (mouse-transmission) and plain mouse are untouched", () => {
    //#given
    for (const agent of ["mouse-transmission", "mouse", "trinity", "plan"]) {
      const args: Record<string, unknown> = { agent, prompt: CODE_PROMPT }

      //#when
      const applied = applySubagentEnforcement(args, [], {
        resolver: fakeEnforcement("<ENF/>").resolver,
      })

      //#then
      expect(applied).toBe(false)
      expect(args.prompt).toBe(CODE_PROMPT)
    }
  })

  test("existing marker prevents double-apply", () => {
    //#given
    const prompt = `<system-reminder>${SOFTWARE_DEV_ENFORCEMENT_MARKER}\n<ENF/></system-reminder>\n${CODE_PROMPT}`
    const args: Record<string, unknown> = { agent: "mouse-source", prompt }

    //#when
    const applied = applySubagentEnforcement(args, [], {
      resolver: fakeEnforcement("<ENF/>").resolver,
    })

    //#then
    expect(applied).toBe(false)
    expect(args.prompt).toBe(prompt)
  })

  test("no enforcement content means no mutation", () => {
    //#given
    const args: Record<string, unknown> = { agent: "mouse-source", prompt: CODE_PROMPT }

    //#when
    const applied = applySubagentEnforcement(args, [], {
      resolver: fakeEnforcement(undefined).resolver,
    })

    //#then
    expect(applied).toBe(false)
    expect(args.prompt).toBe(CODE_PROMPT)
  })
})

describe("applySubagentEnforcement failClosed errors", () => {
  test("resolver error throws SubagentPolicyError subagent_policy_blocked before spawn", () => {
    //#given a resolver that returns a disabled_skills error
    const errorText =
      'Software-dev enforcement: skill "software-dev" is disabled via disabled_skills, but it is required for this delegation.'
    const args: Record<string, unknown> = { agent: "morpheus", prompt: "plan the work" }
    let thrown: unknown

    //#when
    try {
      applySubagentEnforcement(args, [], { resolver: fakeEnforcement(undefined, errorText).resolver })
    } catch (error) {
      thrown = error
    }

    //#then structured denial, never prompt text
    expect(thrown).toBeInstanceOf(SubagentPolicyError)
    const denied = thrown as SubagentPolicyError
    expect(denied.code).toBe(SUBAGENT_POLICY_BLOCKED_ERROR_CODE)
    expect(denied.error).toBe("subagent_policy_blocked")
    expect(denied.message).toContain(errorText)
    expect(denied.remediation).toEqual({ disabled_skills: ["software-dev"] })
    expect(args.prompt).toBe("plan the work")
  })

  test("missing tdd-enforcer error carries load_skills remediation", () => {
    //#given a resolver that returns the failClosed missing-tdd-enforcer error
    const errorText =
      'TDD enforcement (issue #127): category "source" writes code and requires load_skills to include "tdd-enforcer". Add "tdd-enforcer" to load_skills. See docs/guides/quality.md Part B.'
    const args: Record<string, unknown> = { agent: "mouse-source", prompt: CODE_PROMPT }

    //#when / #then
    expect(() =>
      applySubagentEnforcement(args, [], { resolver: fakeEnforcement(undefined, errorText).resolver }),
    ).toThrow(SubagentPolicyError)
    try {
      applySubagentEnforcement(args, [], { resolver: fakeEnforcement(undefined, errorText).resolver })
    } catch (error) {
      expect((error as SubagentPolicyError).remediation).toEqual({ load_skills: ["tdd-enforcer"] })
    }
  })

  test("unavailable skill error carries load_skills remediation", () => {
    //#given
    const errorText = "Skills not found: ghost-skill. Available: a, b"
    const args: Record<string, unknown> = { agent: "mouse-source", prompt: CODE_PROMPT }
    let thrown: unknown

    //#when
    try {
      applySubagentEnforcement(args, [], { resolver: fakeEnforcement(undefined, errorText).resolver })
    } catch (error) {
      thrown = error
    }

    //#then
    expect((thrown as SubagentPolicyError).remediation).toEqual({ load_skills: ["ghost-skill"] })
  })
})

describe("applySubagentEnforcement resolver deps", () => {
  test("forwards enforcement config, disabledSkills and browserProvider to the resolver", () => {
    //#given
    const args: Record<string, unknown> = { agent: "morpheus", prompt: "plan the work" }
    const disabledSkills = new Set(["matrixx-self-config"])
    const { resolver, calls } = fakeEnforcement("<ENF/>")

    //#when
    applySubagentEnforcement(args, [], {
      resolver,
      enforcement: { enabled: false, orchestrators: ["morpheus"] },
      disabledSkills,
      browserProvider: "agent-browser",
    })

    //#then
    expect(calls[0].options).toEqual({
      enforcement: { enabled: false, orchestrators: ["morpheus"] },
      disabledSkills,
      browserProvider: "agent-browser",
    })
  })

  test("enabled/mode deps override the base enforcement config", () => {
    //#given
    const args: Record<string, unknown> = { agent: "morpheus", prompt: "plan the work" }
    const { resolver, calls } = fakeEnforcement("<ENF/>")

    //#when
    applySubagentEnforcement(args, [], {
      resolver,
      enforcement: { enabled: true, mode: "autoAppend" },
      enabled: false,
      mode: "failClosed",
    })

    //#then
    expect(calls[0].options).toEqual({
      enforcement: { enabled: false, mode: "failClosed" },
      disabledSkills: undefined,
      browserProvider: undefined,
    })
  })
})
