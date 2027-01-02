/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import type { MatrixxConfig } from "../../../../src/config"
import {
  applySubagentPolicy,
  SUBAGENT_POLICY_BLOCKED_ERROR_CODE,
  SubagentPolicyError,
} from "../../../../src/plugin/tool/subagent-policy/index"
import { applySkillPrepend } from "../../../../src/plugin/tool/subagent-policy/skill-prepend"
import { buildSubagentPolicyDeps } from "../../../../src/plugin/tool/subagent-policy/wiring"
import { SOFTWARE_DEV_ENFORCEMENT_MARKER } from "../../../../src/shared/software-dev-gating/constants"
import { resolveSkillContent } from "../../../../src/shared/subagent/skill-resolver"

function subagentInput() {
  return { tool: "subagent", sessionID: "ses_parent", callID: "call_1" }
}

function configWith(overrides: Record<string, unknown>): MatrixxConfig {
  return overrides as unknown as MatrixxConfig
}

function expectBlocked(run: () => void): SubagentPolicyError {
  let thrown: unknown
  try {
    run()
  } catch (error) {
    thrown = error
  }
  expect(thrown).toBeInstanceOf(SubagentPolicyError)
  const denied = thrown as SubagentPolicyError
  expect(denied.code).toBe(SUBAGENT_POLICY_BLOCKED_ERROR_CODE)
  expect(denied.error).toBe("subagent_policy_blocked")
  return denied
}

describe("disabledSkills plumbing", () => {
  test("applySkillPrepend forwards disabledSkills to the resolver", () => {
    //#given a disabled-skill set
    const disabledSkills = new Set(["tdd-enforcer"])
    const seen: Array<Set<string> | undefined> = []
    const args: Record<string, unknown> = { prompt: "do it", load_skills: ["tdd-enforcer"] }

    //#when
    applySkillPrepend(
      args,
      (_skills, options) => {
        seen.push(options.disabledSkills)
        return { content: undefined, error: null }
      },
      { disabledSkills },
    )

    //#then
    expect(seen).toEqual([disabledSkills])
  })

  test("skill-resolver rejects a disabled skill (no matrixx-self-config force-load)", () => {
    //#given matrixx-self-config explicitly disabled
    const blocked = resolveSkillContent(["matrixx-self-config"], {
      disabledSkills: new Set(["matrixx-self-config"]),
    })

    //#then it is not force-loaded and surfaces the not-found error
    expect(blocked.content).toBeUndefined()
    expect(String(blocked.error)).toContain("Skills not found: matrixx-self-config")

    //#given tdd-enforcer disabled
    const tddBlocked = resolveSkillContent(["tdd-enforcer"], {
      disabledSkills: new Set(["tdd-enforcer"]),
    })

    //#then it fails closed like any other disabled skill
    expect(tddBlocked.content).toBeUndefined()
    expect(String(tddBlocked.error)).toContain("Skills not found: tdd-enforcer")

    //#given an unrelated disabled entry
    const allowed = resolveSkillContent(["matrixx-self-config"], {
      disabledSkills: new Set(["tdd-enforcer"]),
    })

    //#then the skill still resolves
    expect(allowed.error).toBeNull()
    expect(typeof allowed.content).toBe("string")
  })
})

describe("subagent policy disabled_skills fail-closed", () => {
  test("orchestrator delegation with disabled_skills software-dev throws subagent_policy_blocked", () => {
    //#given an orchestrator delegation with software-dev disabled in config
    const deps = buildSubagentPolicyDeps(configWith({ disabled_skills: ["software-dev"] }))
    const args: Record<string, unknown> = { agent: "morpheus", prompt: "plan the work" }

    //#when / #then it fails closed before spawn with a structured denial
    const denied = expectBlocked(() =>
      applySubagentPolicy(subagentInput(), { args }, deps),
    )
    expect(denied.message).toContain("software-dev")
    expect(denied.message).toContain("disabled_skills")
    expect(denied.remediation).toEqual({ disabled_skills: ["software-dev"] })
    expect(args.prompt).toBe("plan the work")
  })

  test("executor with disabled tdd-enforcer throws subagent_policy_blocked (sati)", () => {
    //#given a sati executor delegation with tdd-enforcer explicitly disabled
    const deps = buildSubagentPolicyDeps(configWith({ disabled_skills: ["tdd-enforcer"] }))
    const args: Record<string, unknown> = { agent: "sati", prompt: "implement the login feature" }

    //#when / #then
    const denied = expectBlocked(() => applySubagentPolicy(subagentInput(), { args }, deps))
    expect(denied.message).toContain("tdd-enforcer")
    expect(denied.message).toContain("disabled_skills")
    expect(denied.remediation).toEqual({ disabled_skills: ["tdd-enforcer"] })
  })

  test("executor with tdd_enforcer opt-out throws subagent_policy_blocked (mouse-source)", () => {
    //#given tdd_enforcer disabled in config (wiring mirrors it into disabledSkills)
    const deps = buildSubagentPolicyDeps(configWith({ tdd_enforcer: { enabled: false } }))
    const args: Record<string, unknown> = { agent: "mouse-source", prompt: "implement the login feature" }

    //#when / #then the TDD gate is bypassed but software-dev enforcement blocks
    const denied = expectBlocked(() => applySubagentPolicy(subagentInput(), { args }, deps))
    expect(denied.message).toContain("tdd-enforcer")
  })

  test("softwareDevEnforcement.enabled=false exempts normal enforcement", () => {
    //#given the master kill-switch with no explicit disabled entries
    const deps = buildSubagentPolicyDeps(
      configWith({ softwareDevEnforcement: { enabled: false } }),
    )
    const orchArgs: Record<string, unknown> = { agent: "morpheus", prompt: "plan the work" }
    const satiArgs: Record<string, unknown> = {
      agent: "sati",
      prompt: "implement the login feature",
    }
    const mouseArgs: Record<string, unknown> = {
      agent: "mouse-source",
      prompt: "implement the login feature",
      load_skills: ["tdd-enforcer"],
    }

    //#when
    applySubagentPolicy(subagentInput(), { args: orchArgs }, deps)
    applySubagentPolicy(subagentInput(), { args: satiArgs }, deps)
    applySubagentPolicy(subagentInput(), { args: mouseArgs }, {
      ...deps,
      skillResolver: () => ({ content: "<TDD/>", error: null }),
    })

    //#then no template is injected on any target
    expect(orchArgs.prompt).toBe("plan the work")
    expect(satiArgs.prompt).toBe("implement the login feature")
    expect(mouseArgs.prompt).toBe("<matrixx-skill-content>\n<TDD/>\n</matrixx-skill-content>\n\nimplement the login feature")
    expect(String(mouseArgs.prompt)).not.toContain(SOFTWARE_DEV_ENFORCEMENT_MARKER)
  })

  test("disabled_skills still fails closed when softwareDevEnforcement.enabled=false", () => {
    //#given the master kill-switch plus an explicit disabled entry
    const deps = buildSubagentPolicyDeps(
      configWith({
        softwareDevEnforcement: { enabled: false },
        disabled_skills: ["software-dev"],
      }),
    )
    const args: Record<string, unknown> = { agent: "niobe", prompt: "plan the work" }

    //#when / #then explicit disabled entries are never silently bypassed
    const denied = expectBlocked(() => applySubagentPolicy(subagentInput(), { args }, deps))
    expect(denied.message).toContain("disabled_skills")
  })

  test("autoAppend suppresses the missing-tdd-enforcer error and prepends the subset", () => {
    //#given autoAppend mode with no disabled entries
    const deps = buildSubagentPolicyDeps(
      configWith({ softwareDevEnforcement: { mode: "autoAppend" } }),
    )
    const args: Record<string, unknown> = {
      agent: "sati",
      prompt: "implement the login feature",
    }

    //#when
    applySubagentPolicy(subagentInput(), { args }, deps)

    //#then both subset templates are prepended with no error
    const prompt = String(args.prompt)
    expect(prompt).toContain(SOFTWARE_DEV_ENFORCEMENT_MARKER)
    expect(prompt).toContain("# TDD Enforcer")
    expect(prompt).toContain("# Git Master Agent")
    expect(prompt).not.toContain("Software Development Pipeline")
  })

  test("autoAppend never suppresses an explicit disabled-skill block", () => {
    //#given autoAppend mode plus an explicit disabled entry
    const deps = buildSubagentPolicyDeps(
      configWith({
        softwareDevEnforcement: { mode: "autoAppend" },
        disabled_skills: ["tdd-enforcer"],
      }),
    )
    const args: Record<string, unknown> = {
      agent: "sati",
      prompt: "implement the login feature",
    }

    //#when / #then
    const denied = expectBlocked(() => applySubagentPolicy(subagentInput(), { args }, deps))
    expect(denied.message).toContain("tdd-enforcer")
    expect(denied.message).toContain("disabled_skills")
  })

  test("duplicate software-dev in load_skills does not duplicate the template", () => {
    //#given an orchestrator delegation already loading software-dev
    const deps = buildSubagentPolicyDeps(configWith({}))
    const args: Record<string, unknown> = {
      agent: "morpheus",
      prompt: "plan the work",
      load_skills: ["software-dev"],
    }

    //#when
    applySubagentPolicy(subagentInput(), { args }, {
      ...deps,
      skillResolver: () => ({ content: "<SD/>", error: null }),
    })

    //#then skill content is prepended once and enforcement adds nothing
    expect(args.prompt).toBe("<matrixx-skill-content>\n<SD/>\n</matrixx-skill-content>\n\nplan the work")
    expect(String(args.prompt).split(SOFTWARE_DEV_ENFORCEMENT_MARKER).length).toBe(1)
    expect(args).not.toHaveProperty("load_skills")
  })
})
