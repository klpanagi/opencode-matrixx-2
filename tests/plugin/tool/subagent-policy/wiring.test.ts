/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import type { MatrixxConfig } from "../../../../src/config"
import { applySubagentPolicy } from "../../../../src/plugin/tool/subagent-policy/index"
import { buildSubagentPolicyDeps } from "../../../../src/plugin/tool/subagent-policy/wiring"

function configWith(overrides: Record<string, unknown>): MatrixxConfig {
  return {
    agents: {
      "mouse-source": { model: "orig/model" },
      "mouse-bullet-time": { model: "orig/model" },
    },
    categories: {
      source: { complexity_downgrades: { "1": "cheap/model", "2": "cheap/model" } },
    },
    // Complexity-focused fixture: TDD gate behavior is covered in tdd-gate.test.ts.
    tdd_enforcer: { enabled: false },
    ...overrides,
  } as unknown as MatrixxConfig
}

function subagentInput() {
  return { tool: "subagent", sessionID: "ses_parent", callID: "call_1" }
}

function noEnforcement() {
  return { content: undefined, error: null }
}

describe("wired subagent policy (production deps)", () => {
  test("explicit model downgraded on trivial prompt", () => {
    //#given
    const deps = buildSubagentPolicyDeps(configWith({}))
    const output = {
      args: {
        agent: "mouse-source",
        description: "fix typo",
        prompt: "fix typo in src/foo.ts",
        model: "orig/model",
      } as Record<string, unknown>,
    }

    //#when (enforcement stubbed: the fixture disables tdd_enforcer, which
    // blocks code-shaped delegations in the merged software-dev enforcement)
    applySubagentPolicy(subagentInput(), output, { ...deps, enforcementResolver: noEnforcement })

    //#then
    expect(output.args.model).toBe("cheap/model")
  })

  test("absent model resolves agent default then downgrades", () => {
    //#given
    const deps = buildSubagentPolicyDeps(configWith({}))
    const output = {
      args: {
        agent: "mouse-bullet-time",
        description: "fix typo",
        prompt: "fix typo",
      } as Record<string, unknown>,
    }

    //#when
    applySubagentPolicy(subagentInput(), output, {
      ...deps,
      complexity: {
        ...deps.complexity,
        downgrades: { "bullet-time": { "1": "cheap/model" } },
      },
    })

    //#then
    expect(output.args.model).toBe("cheap/model")
  })

  test("absent model stays absent when nothing is resolvable (no blind chain fallback)", () => {
    //#given no user model override and no connected-provider resolution — injecting
    // an unconfirmed chain[0] model made native spawns hard-fail in E2E
    const deps = buildSubagentPolicyDeps(
      configWith({ agents: {}, global_model: undefined }),
    )
    const output = {
      args: {
        agent: "mouse-bullet-time",
        description: "fix typo",
        prompt: "fix typo",
      } as Record<string, unknown>,
    }

    //#when
    applySubagentPolicy(subagentInput(), output, deps)

    //#then the transformer must NOT inject an explicit model; opencode falls back
    expect(output.args.model).toBeUndefined()
  })

  test("complex prompt is never rewritten", () => {
    //#given
    const deps = buildSubagentPolicyDeps(configWith({}))
    const output = {
      args: {
        agent: "mouse-source",
        description: "redesign architecture",
        prompt: "redesign system-wide architecture across platform modules",
        model: "orig/model",
      } as Record<string, unknown>,
    }

    //#when
    applySubagentPolicy(subagentInput(), output, deps)

    //#then
    expect(output.args.model).toBe("orig/model")
  })

  test("continuation is never rewritten", () => {
    //#given
    const deps = buildSubagentPolicyDeps(configWith({}))
    const output = {
      args: {
        agent: "mouse-source",
        description: "fix typo",
        prompt: "fix typo",
        model: "orig/model",
        sessionID: "ses_abc123",
      } as Record<string, unknown>,
    }

    //#when
    applySubagentPolicy(subagentInput(), output, deps)

    //#then
    expect(output.args.model).toBe("orig/model")
  })

  test("global complexityDowngrades map applies when no per-category entry", () => {
    //#given
    const deps = buildSubagentPolicyDeps(
      configWith({
        categories: {},
        complexityDowngrades: { source: { "1": "global-cheap/model" } },
      }),
    )
    const output = {
      args: {
        agent: "mouse-source",
        description: "fix typo",
        prompt: "fix typo",
        model: "orig/model",
      } as Record<string, unknown>,
    }

    //#when
    applySubagentPolicy(subagentInput(), output, deps)

    //#then
    expect(output.args.model).toBe("global-cheap/model")
  })
})

describe("buildSubagentPolicyDeps config plumbing", () => {
  test("disabledSkills mirrors agent-config-handler (disabled_skills + opt-in self-config + tdd opt-out)", () => {
    //#given the fixture disables tdd_enforcer and leaves matrixx-self-config opt-out
    const defaults = buildSubagentPolicyDeps(configWith({}))

    //#then both derived disabled entries are present
    expect(defaults.disabledSkills?.has("matrixx-self-config")).toBe(true)
    expect(defaults.disabledSkills?.has("tdd-enforcer")).toBe(true)

    //#given explicit disabled_skills plus opt-ins enabled
    const enabled = buildSubagentPolicyDeps(
      configWith({
        disabled_skills: ["software-dev"],
        tdd_enforcer: { enabled: true },
        matrixx_self_config: { enabled: true },
      }),
    )

    //#then config disabled_skills are kept and derived entries drop out
    expect(enabled.disabledSkills?.has("software-dev")).toBe(true)
    expect(enabled.disabledSkills?.has("matrixx-self-config")).toBe(false)
    expect(enabled.disabledSkills?.has("tdd-enforcer")).toBe(false)
  })

  test("passes resolved softwareDevEnforcement config, enabled switch and browserProvider", () => {
    //#given a plugin config with enforcement overrides and a browser provider
    const deps = buildSubagentPolicyDeps(
      configWith({
        browser_automation_engine: { provider: "agent-browser" },
        softwareDevEnforcement: {
          enabled: false,
          mode: "autoAppend",
          orchestrators: ["oracle"],
        },
      }),
    )

    //#then resolved fields flow into the policy deps
    expect(deps.softwareDevEnforcement?.orchestrators).toEqual(["oracle"])
    expect(deps.softwareDevEnforcement?.mode).toBe("autoAppend")
    expect(deps.softwareDevEnforcement?.enabled).toBe(false)
    expect(deps.enabled).toBe(false)
    expect(deps.enforcementMode).toBe("autoAppend")
    expect(deps.browserProvider).toBe("agent-browser")
  })

  test("defaults softwareDevEnforcement and browserProvider when absent", () => {
    //#given an empty softwareDevEnforcement block (configWith otherwise disables tdd)
    const deps = buildSubagentPolicyDeps(configWith({ softwareDevEnforcement: {} }))

    //#then defaults resolve to morpheus+niobe, enabled, failClosed and playwright
    expect(deps.softwareDevEnforcement?.orchestrators).toEqual(["morpheus", "niobe"])
    expect(deps.softwareDevEnforcement?.enabled).toBe(true)
    expect(deps.enabled).toBe(true)
    expect(deps.enforcementMode).toBe("failClosed")
    expect(deps.browserProvider).toBe("playwright")
  })
})
