/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import {
  applySubagentPolicy,
  SUBAGENT_POLICY_BLOCKED_ERROR_CODE,
  SubagentPolicyError,
} from "../../../../src/plugin/tool/subagent-policy/index"
import { SOFTWARE_DEV_ENFORCEMENT_MARKER } from "../../../../src/shared/software-dev-gating/constants"

function inputFor(tool: string) {
  return { tool, sessionID: "ses_parent", callID: "call_1" }
}

describe("applySubagentPolicy orchestration", () => {
  test("non-subagent tools pass through untouched", () => {
    //#given
    const input = inputFor("bash")
    const output = { args: { command: "ls", load_skills: ["tdd-enforcer"] } as Record<string, unknown> }

    //#when
    applySubagentPolicy(input, output)

    //#then
    expect(output.args).toEqual({ command: "ls", load_skills: ["tdd-enforcer"] })
  })

  test("skill-less subagent call leaves prompt byte-identical", () => {
    //#given
    const prompt = "Summarize the quarterly report highlights."
    const input = inputFor("subagent")
    const output = {
      args: { agent: "mouse-transmission", description: "d", prompt } as Record<string, unknown>,
    }

    //#when
    applySubagentPolicy(input, output, {
      skillResolver: () => {
        throw new Error("must not be called without skills")
      },
    })

    //#then
    expect(output.args.prompt).toBe(prompt)
    expect(output.args.prompt).toBe("Summarize the quarterly report highlights.")
  })

  test("extra load_skills key survives core strip and is consumed", () => {
    //#given
    const stripLikeCore = (event: { tool: string; input: Record<string, unknown> }) => {
      if (event.tool !== "subagent") return
      if (event.input.model !== "" && event.input.sessionID !== "") return
      const next = { ...event.input }
      if (next.model === "") delete next.model
      if (next.sessionID === "") delete next.sessionID
      event.input = next
    }
    const event = {
      tool: "subagent",
      input: {
        agent: "mouse-transmission",
        description: "d",
        prompt: "Summarize the highlights.",
        model: "",
        sessionID: "",
        load_skills: ["tdd-enforcer"],
      } as Record<string, unknown>,
    }

    //#when
    stripLikeCore(event)
    applySubagentPolicy(inputFor(event.tool), { args: event.input }, {
      skillResolver: (skills: string[]) => ({
        content: `resolved:${skills.join(",")}`,
        error: null,
      }),
    })

    //#then
    expect(event.input.prompt).toBe("<matrixx-skill-content>\nresolved:tdd-enforcer\n</matrixx-skill-content>\n\nSummarize the highlights.")
    expect(event.input).not.toHaveProperty("load_skills")
  })

  test("unknown skill surfaces as thrown error", () => {
    //#given
    const input = inputFor("subagent")
    const output = {
      args: {
        agent: "mouse-source",
        description: "d",
        prompt: "do it",
        load_skills: ["tdd-enforcer", "ghost-skill"],
      } as Record<string, unknown>,
    }

    //#when / #then
    expect(() =>
      applySubagentPolicy(input, output, {
        skillResolver: (skills: string[]) => ({
          content: undefined,
          error: `Skills not found: ${skills.join(",")}`,
        }),
      }),
    ).toThrow("ghost-skill")
  })

  test("strips background affordances before execution and logs each key", () => {
    //#given
    const logged: Array<{ message: string; data?: unknown }> = []
    const input = inputFor("subagent")
    const output = {
      args: {
        agent: "mouse-transmission",
        description: "d",
        prompt: "do it",
        sessionID: "ses_child",
        model: "provider/model",
        background: true,
        run_in_background: false,
        load_skills: ["tdd-enforcer"],
        complexity: 1,
      } as Record<string, unknown>,
    }

    //#when
    applySubagentPolicy(input, output, {
      skillResolver: (skills: string[]) => ({
        content: `resolved:${skills.join(",")}`,
        error: null,
      }),
      log: (message: string, data?: unknown) => logged.push({ message, data }),
    })

    //#then
    expect(output.args).not.toHaveProperty("background")
    expect(output.args).not.toHaveProperty("run_in_background")
    expect(output.args).not.toHaveProperty("load_skills")
    expect(output.args).not.toHaveProperty("complexity")
    expect(output.args).toEqual({
      agent: "mouse-transmission",
      description: "d",
      prompt: "<matrixx-skill-content>\nresolved:tdd-enforcer\n</matrixx-skill-content>\n\ndo it",
      sessionID: "ses_child",
      model: "provider/model",
    })
    expect(logged.map((entry) => entry.data)).toEqual([{ key: "background" }, { key: "run_in_background" }])
    expect(logged.every((entry) => entry.message === "[subagent-policy] stripped background affordance")).toBe(true)
  })

  test("non-subagent call keeps background keys untouched", () => {
    //#given
    const logged: string[] = []
    const input = inputFor("bash")
    const output = {
      args: { command: "ls", background: true, run_in_background: true } as Record<string, unknown>,
    }

    //#when
    applySubagentPolicy(input, output, { log: (message: string) => logged.push(message) })

    //#then
    expect(output.args).toEqual({ command: "ls", background: true, run_in_background: true })
    expect(logged).toEqual([])
  })
})

describe("applySubagentPolicy merged enforcement pass", () => {
  test("morpheus/niobe orchestrators get the FULL software-dev template prepended", () => {
    //#given native subagent calls targeting the default orchestrators
    for (const agent of ["morpheus", "niobe"]) {
      const output = {
        args: { agent, prompt: "plan the work" } as Record<string, unknown>,
      }

      //#when the single policy pass runs
      applySubagentPolicy(inputFor("subagent"), output)

      //#then the full template is prepended once inside a system-reminder wrapper
      const prompt = String(output.args.prompt)
      expect(prompt).toContain("<system-reminder>")
      expect(prompt).toContain(SOFTWARE_DEV_ENFORCEMENT_MARKER)
      expect(prompt).toContain("Software Development Pipeline")
      expect(prompt.endsWith("plan the work")).toBe(true)
    }
  })

  test("keymaker and oracle receive NO enforcement by default", () => {
    //#given native subagent calls targeting non-default orchestrators
    for (const agent of ["keymaker", "oracle"]) {
      const output = {
        args: { agent, prompt: "plan the work" } as Record<string, unknown>,
      }

      //#when the policy runs
      applySubagentPolicy(inputFor("subagent"), output)

      //#then the prompt is untouched
      expect(output.args.prompt).toBe("plan the work")
    }
  })

  test("mouse-* code-writing executor gets the SUBSET template", () => {
    //#given a mouse-source delegation that already carries tdd-enforcer
    const output = {
      args: {
        agent: "mouse-source",
        prompt: "implement the login feature",
        load_skills: ["tdd-enforcer"],
      } as Record<string, unknown>,
    }

    //#when the single policy pass runs
    applySubagentPolicy(inputFor("subagent"), output, {
      skillResolver: () => ({ content: "<TDD/>", error: null }),
    })

    //#then only the executor subset is prepended, outermost after skill content
    const prompt = String(output.args.prompt)
    expect(prompt).toContain(SOFTWARE_DEV_ENFORCEMENT_MARKER)
    expect(prompt).toContain("# Git Master Agent")
    expect(prompt).not.toContain("# TDD Enforcer")
    expect(prompt).not.toContain("Software Development Pipeline")
    expect(prompt.endsWith("<matrixx-skill-content>\n<TDD/>\n</matrixx-skill-content>\n\nimplement the login feature")).toBe(true)
  })

  test("sati maps to construct and gets the SUBSET template", () => {
    //#given a sati delegation that already carries tdd-enforcer
    const output = {
      args: {
        agent: "sati",
        prompt: "write a failing test then refactor the parser",
        load_skills: ["tdd-enforcer"],
      } as Record<string, unknown>,
    }

    //#when the single policy pass runs
    applySubagentPolicy(inputFor("subagent"), output, {
      skillResolver: () => ({ content: "<TDD/>", error: null }),
    })

    //#then the executor subset is prepended, never the full template
    const prompt = String(output.args.prompt)
    expect(prompt).toContain(SOFTWARE_DEV_ENFORCEMENT_MARKER)
    expect(prompt).toContain("# Git Master Agent")
    expect(prompt).not.toContain("Software Development Pipeline")
  })

  test("resolver error fails closed with subagent_policy_blocked", () => {
    //#given an orchestrator delegation with software-dev blocked via disabledSkills
    const output = {
      args: { agent: "morpheus", prompt: "plan the work" } as Record<string, unknown>,
    }
    let thrown: unknown

    //#when
    try {
      applySubagentPolicy(inputFor("subagent"), output, {
        disabledSkills: new Set(["software-dev"]),
      })
    } catch (error) {
      thrown = error
    }

    //#then structured denial before spawn and no prompt mutation
    expect(thrown).toBeInstanceOf(SubagentPolicyError)
    const denied = thrown as SubagentPolicyError
    expect(denied.code).toBe(SUBAGENT_POLICY_BLOCKED_ERROR_CODE)
    expect(denied.error).toBe("subagent_policy_blocked")
    expect(denied.message).toContain("disabled_skills")
    expect(output.args.prompt).toBe("plan the work")
  })

  test("existing marker dedupes repeated enforcement passes", () => {
    //#given a morpheus delegation already enforced once
    const output = {
      args: { agent: "morpheus", prompt: "plan the work" } as Record<string, unknown>,
    }
    applySubagentPolicy(inputFor("subagent"), output)
    const injected = String(output.args.prompt)

    //#when the policy runs again on the injected prompt
    applySubagentPolicy(inputFor("subagent"), output)

    //#then the prompt is byte-identical (no double-inject)
    expect(output.args.prompt).toBe(injected)
    expect(injected.split(SOFTWARE_DEV_ENFORCEMENT_MARKER).length).toBe(2)
  })

  test("duplicate software-dev in load_skills does not duplicate the template", () => {
    //#given an orchestrator delegation already asking for software-dev
    const output = {
      args: {
        agent: "morpheus",
        prompt: "plan the work",
        load_skills: ["software-dev"],
      } as Record<string, unknown>,
    }

    //#when the single policy pass runs
    applySubagentPolicy(inputFor("subagent"), output, {
      skillResolver: () => ({ content: "<SD/>", error: null }),
    })

    //#then skill content is prepended once and enforcement adds nothing
    expect(output.args.prompt).toBe("<matrixx-skill-content>\n<SD/>\n</matrixx-skill-content>\n\nplan the work")
    expect(String(output.args.prompt)).not.toContain(SOFTWARE_DEV_ENFORCEMENT_MARKER)
    expect(output.args).not.toHaveProperty("load_skills")
  })
})
