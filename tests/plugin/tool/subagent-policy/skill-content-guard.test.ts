/// <reference types="bun-types" />
import { beforeEach, describe, expect, test } from "bun:test"
import { createInputSecretGuardHook } from "../../../../src/hooks/input-secret-guard/hook"
import { clearAll } from "../../../../src/hooks/input-secret-guard/session-allow-cache"
import type { MatrixxContext } from "../../../../src/plugin/tool/context"
import { applySubagentPolicy } from "../../../../src/plugin/tool/subagent-policy/index"
import { SOFTWARE_DEV_ENFORCEMENT_MARKER } from "../../../../src/shared/software-dev-gating/constants"
import { resetNotifySink, setNotifySink } from "../../../../src/shared/runtime/notify"
import {
  SKILL_CONTENT_CLOSE_TAG,
  SKILL_CONTENT_OPEN_TAG,
  wrapSkillContent,
} from "../../../../src/shared/subagent/skill-block"
import { createBuiltinSkills } from "../../../../src/skills/loader/factories"

const CODE_PROMPT = "Implement the failing tests for src/foo.ts"
const SYNTHETIC_AKIA = "AKIAIOSFODNN7EXAMPLE"

type ToastCall = { level: string; message: string }

function guardContext(): MatrixxContext {
  return { directory: "/tmp" } as unknown as MatrixxContext
}

function captureToasts(): ToastCall[] {
  const toasts: ToastCall[] = []
  setNotifySink((level, message) => {
    toasts.push({ level, message })
  })
  return toasts
}

function reviewWorkTemplate(): string {
  const skill = createBuiltinSkills({}).find((s) => s.name === "review-work")
  if (!skill) throw new Error("missing builtin skill: review-work")
  return skill.template
}

describe("subagent skill prepend through input-secret-guard", () => {
  beforeEach(() => {
    clearAll()
    resetNotifySink()
  })

  test("policy-prepended builtin skill content is wrapped and resolves without throw", async () => {
    //#given
    const template = reviewWorkTemplate()
    const output = {
      args: {
        agent: "mouse-source",
        description: "d",
        prompt: CODE_PROMPT,
        load_skills: ["review-work"],
      } as Record<string, unknown>,
    }

    //#when
    applySubagentPolicy({ tool: "subagent" }, output, {
      tddEnabled: false,
      skillResolver: () => ({ content: template, error: null }),
      enforcementResolver: () => ({ content: undefined, error: null }),
    })

    //#then
    const prompt = String(output.args.prompt)
    expect(prompt).toContain(wrapSkillContent(template, CODE_PROMPT))
    const toasts = captureToasts()
    const hook = createInputSecretGuardHook(guardContext(), undefined)
    const parts = [{ type: "text", text: prompt }]
    const result = hook["chat.message"](
      { sessionID: "s-policy-skill" },
      { message: {}, parts },
    )
    await expect(result).resolves.toBeUndefined()
    expect(toasts.length).toBe(0)
    expect(parts[0].text).toBe(prompt)
  })

  test("full enforcement path prefixes the system-reminder then the wrapped skill block", async () => {
    //#given
    const template = reviewWorkTemplate()
    const output = {
      args: {
        agent: "mouse-source",
        description: "d",
        prompt: CODE_PROMPT,
        load_skills: ["review-work"],
      } as Record<string, unknown>,
    }

    //#when
    applySubagentPolicy({ tool: "subagent" }, output, {
      tddEnabled: false,
      skillResolver: () => ({ content: template, error: null }),
      enforcementResolver: () => ({ content: "<ENF/>", error: null }),
    })

    //#then
    const prompt = String(output.args.prompt)
    expect(
      prompt.startsWith(
        `<system-reminder>${SOFTWARE_DEV_ENFORCEMENT_MARKER}\n<ENF/></system-reminder>\n${SKILL_CONTENT_OPEN_TAG}\n`,
      ),
    ).toBe(true)
    expect(prompt).toContain(`${SKILL_CONTENT_CLOSE_TAG}\n\n${CODE_PROMPT}`)
    const toasts = captureToasts()
    const hook = createInputSecretGuardHook(guardContext(), undefined)
    const parts = [{ type: "text", text: prompt }]
    const result = hook["chat.message"](
      { sessionID: "s-policy-enforced" },
      { message: {}, parts },
    )
    await expect(result).resolves.toBeUndefined()
    expect(toasts.length).toBe(0)
    expect(parts[0].text).toBe(prompt)
  })

  test("blocklist secret inside skill content is rejected with redacted message", async () => {
    //#given
    const output = {
      args: {
        agent: "mouse-source",
        description: "d",
        prompt: CODE_PROMPT,
        load_skills: ["review-work"],
      } as Record<string, unknown>,
    }
    applySubagentPolicy({ tool: "subagent" }, output, {
      tddEnabled: false,
      skillResolver: () => ({ content: `deploy with ${SYNTHETIC_AKIA}`, error: null }),
      enforcementResolver: () => ({ content: undefined, error: null }),
    })
    const prompt = String(output.args.prompt)
    captureToasts()
    const hook = createInputSecretGuardHook(guardContext(), undefined)
    let err: Error | null = null

    //#when
    try {
      await hook["chat.message"](
        { sessionID: "s-policy-skill-secret" },
        { message: {}, parts: [{ type: "text", text: prompt }] },
      )
    } catch (e) {
      err = e as Error
    }

    //#then
    expect(err).not.toBeNull()
    expect(err!.message).toContain("Potential secret")
    expect(err!.message).not.toContain(SYNTHETIC_AKIA)
  })
})
