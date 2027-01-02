/// <reference types="bun-types" />
import { beforeEach, describe, expect, test } from "bun:test"
import { createInputSecretGuardHook } from "../../../src/hooks/input-secret-guard/hook"
import { clearAll } from "../../../src/hooks/input-secret-guard/session-allow-cache"
import { ContextCollector } from "../../../src/features/context-injection/injector"
import { _resetForTesting } from "../../../src/features/session-state/state"
import { createKeywordDetectorHook } from "../../../src/hooks/keyword-detector/hook"
import { extractPromptText } from "../../../src/hooks/keyword-detector/detector"
import { resetNotifySink, setNotifySink } from "../../../src/shared/runtime/notify"
import type { MatrixxContext } from "../../../src/plugin/tool/context"
import { createBuiltinSkills } from "../../../src/skills/loader/factories"
import { SKILL_CONTENT_OPEN_TAG, wrapSkillContent } from "../../../src/shared/subagent/skill-block"
import { createSystemDirective, isSystemDirective } from "../../../src/shared/text/system-directive"

type ToastCall = { level: string; message: string }

function mockCtx(capture?: { toasts: ToastCall[] }) {
  const toasts = capture?.toasts ?? []
  setNotifySink((level, message) => {
    toasts.push({ level, message })
  })
  return {
    directory: "/tmp",
  } as unknown as MatrixxContext
}

const SYNTHETIC_OPENAI = "sk-proj-abcdefghij12345678901234567890"
const SYNTHETIC_AKIA = "AKIAIOSFODNN7EXAMPLE"
const WARN_TEXT = "api_key= hunter2notarealsecretvalue123"

describe("createInputSecretGuardHook", () => {
  beforeEach(() => {
    clearAll()
    resetNotifySink()
  })

  test("throws on blocklist with redacted preview not containing raw secret", async () => {
    //#given
    const capture = { toasts: [] as ToastCall[] }
    const hook = createInputSecretGuardHook(mockCtx(capture), undefined)
    let err: Error | null = null
    //#when
    try {
      await hook["chat.message"](
        { sessionID: "s1" },
        { message: {}, parts: [{ type: "text", text: SYNTHETIC_OPENAI }] },
      )
    } catch (e) {
      err = e as Error
    }
    //#then
    expect(err).not.toBeNull()
    expect(err!.message).toContain("…")
    expect(err!.message).not.toContain(SYNTHETIC_OPENAI)
    expect(err!.message).not.toContain("abcdefghij12345678901234567890")
    expect(capture.toasts.length).toBe(1)
    expect(capture.toasts[0].message).not.toContain(SYNTHETIC_OPENAI)
    expect(capture.toasts[0].message).toContain("…")
  })

  test("toast body is redacted and does not leak raw secret", async () => {
    //#given
    const capture = { toasts: [] as ToastCall[] }
    const hook = createInputSecretGuardHook(mockCtx(capture), undefined)
    //#when
    try {
      await hook["chat.message"](
        { sessionID: "s-toast" },
        { message: {}, parts: [{ type: "text", text: SYNTHETIC_AKIA }] },
      )
    } catch {}
    //#then
    expect(capture.toasts.length).toBe(1)
    expect(capture.toasts[0].message).not.toContain(SYNTHETIC_AKIA)
    expect(capture.toasts[0].message).toContain("…")
    expect(capture.toasts[0].message).toContain("Potential secret")
  })

  test("enabled false does not throw even with secret", async () => {
    //#given
    const hook = createInputSecretGuardHook(mockCtx(), {
      enabled: false,
      mode: "prompt",
      blocklist_mode: "prompt",
      warnlist_mode: "prompt",
    })
    //#when
    const result = hook["chat.message"](
      { sessionID: "s1" },
      { message: {}, parts: [{ type: "text", text: SYNTHETIC_OPENAI }] },
    )
    //#then
    await expect(result).resolves.toBeUndefined()
  })

  test("system directive prefix is not blocked", async () => {
    //#given
    const hook = createInputSecretGuardHook(mockCtx(), undefined)
    //#when
    const result = hook["chat.message"](
      { sessionID: "s1" },
      { message: {}, parts: [{ type: "text", text: `[SYSTEM DIRECTIVE: MATRIXX - TEST] ${SYNTHETIC_OPENAI}` }] },
    )
    //#then
    await expect(result).resolves.toBeUndefined()
  })

  test("allow once flow: first blocked, reply allow once, second identical passes", async () => {
    //#given
    const hook = createInputSecretGuardHook(mockCtx(), undefined)
    const secret = SYNTHETIC_OPENAI
    try {
      await hook["chat.message"]({ sessionID: "s2" }, { message: {}, parts: [{ type: "text", text: secret }] })
    } catch {}
    //#when
    await hook["chat.message"]({ sessionID: "s2" }, { message: {}, parts: [{ type: "text", text: "allow once" }] })
    const second = hook["chat.message"](
      { sessionID: "s2" },
      { message: {}, parts: [{ type: "text", text: secret }] },
    )
    //#then
    await expect(second).resolves.toBeUndefined()
  })

  test("allow once is one-shot: third identical is blocked again", async () => {
    //#given
    const hook = createInputSecretGuardHook(mockCtx(), undefined)
    const secret = SYNTHETIC_AKIA
    try {
      await hook["chat.message"]({ sessionID: "s-oneshot" }, { message: {}, parts: [{ type: "text", text: secret }] })
    } catch {}
    await hook["chat.message"](
      { sessionID: "s-oneshot" },
      { message: {}, parts: [{ type: "text", text: "allow once" }] },
    )
    await hook["chat.message"](
      { sessionID: "s-oneshot" },
      { message: {}, parts: [{ type: "text", text: secret }] },
    )
    let err: Error | null = null
    //#when
    try {
      await hook["chat.message"](
        { sessionID: "s-oneshot" },
        { message: {}, parts: [{ type: "text", text: secret }] },
      )
    } catch (e) {
      err = e as Error
    }
    //#then
    expect(err).not.toBeNull()
    expect(err!.message).not.toContain(secret)
  })

  test("allow session persists for subsequent sends", async () => {
    //#given
    const hook = createInputSecretGuardHook(mockCtx(), undefined)
    const secret = SYNTHETIC_AKIA
    try {
      await hook["chat.message"]({ sessionID: "s-sess" }, { message: {}, parts: [{ type: "text", text: secret }] })
    } catch {}
    //#when
    await hook["chat.message"](
      { sessionID: "s-sess" },
      { message: {}, parts: [{ type: "text", text: "allow session" }] },
    )
    const second = hook["chat.message"](
      { sessionID: "s-sess" },
      { message: {}, parts: [{ type: "text", text: secret }] },
    )
    const third = hook["chat.message"](
      { sessionID: "s-sess" },
      { message: {}, parts: [{ type: "text", text: secret }] },
    )
    //#then
    await expect(second).resolves.toBeUndefined()
    await expect(third).resolves.toBeUndefined()
  })

  test("mode off suppresses warnlist without throw or toast", async () => {
    //#given
    const capture = { toasts: [] as ToastCall[] }
    const hook = createInputSecretGuardHook(mockCtx(capture), {
      enabled: true,
      mode: "off",
      blocklist_mode: "prompt",
      warnlist_mode: "off",
    })
    //#when
    await hook["chat.message"](
      { sessionID: "s3" },
      { message: {}, parts: [{ type: "text", text: WARN_TEXT }] },
    )
    //#then
    expect(capture.toasts.length).toBe(0)
  })

  test("warnlist off via warnlist_mode off suppresses even when mode is prompt", async () => {
    //#given
    const capture = { toasts: [] as ToastCall[] }
    const hook = createInputSecretGuardHook(mockCtx(capture), {
      enabled: true,
      mode: "prompt",
      blocklist_mode: "prompt",
      warnlist_mode: "off",
    })
    //#when
    await hook["chat.message"](
      { sessionID: "s-warn-off" },
      { message: {}, parts: [{ type: "text", text: WARN_TEXT }] },
    )
    //#then
    expect(capture.toasts.length).toBe(0)
  })

  test("benign message does not throw and no toast", async () => {
    //#given
    const capture = { toasts: [] as ToastCall[] }
    const hook = createInputSecretGuardHook(mockCtx(capture), undefined)
    //#when
    await hook["chat.message"](
      { sessionID: "s-benign" },
      { message: {}, parts: [{ type: "text", text: "hello, please help me refactor this function" }] },
    )
    //#then
    expect(capture.toasts.length).toBe(0)
  })

  test("empty parts does not throw", async () => {
    //#given
    const hook = createInputSecretGuardHook(mockCtx(), undefined)
    //#when
    const result = hook["chat.message"]({ sessionID: "s-empty" }, { message: {}, parts: [] })
    //#then
    await expect(result).resolves.toBeUndefined()
  })

  test("no raw secret substring in throw message or toast for PEM", async () => {
    //#given
    const capture = { toasts: [] as ToastCall[] }
    const hook = createInputSecretGuardHook(mockCtx(capture), undefined)
    const pem = "-----BEGIN PRIVATE KEY----- MIIBIjANBgkqhkiG9w0B"
    let err: Error | null = null
    //#when
    try {
      await hook["chat.message"]({ sessionID: "s-pem" }, { message: {}, parts: [{ type: "text", text: pem }] })
    } catch (e) {
      err = e as Error
    }
    //#then
    expect(err).not.toBeNull()
    expect(err!.message).not.toContain("MIIBIjAN")
    expect(capture.toasts[0].message).not.toContain("MIIBIjAN")
    expect(capture.toasts[0].message).toContain("…[REDACTED]")
  })

  test("quoted allow once with quotes is accepted", async () => {
    //#given
    const hook = createInputSecretGuardHook(mockCtx(), undefined)
    try {
      await hook["chat.message"](
        { sessionID: "s-quoted" },
        { message: {}, parts: [{ type: "text", text: SYNTHETIC_AKIA }] },
      )
    } catch {}
    //#when
    await hook["chat.message"](
      { sessionID: "s-quoted" },
      { message: {}, parts: [{ type: "text", text: '"allow once"' }] },
    )
    const result = hook["chat.message"](
      { sessionID: "s-quoted" },
      { message: {}, parts: [{ type: "text", text: SYNTHETIC_AKIA }] },
    )
    //#then
    await expect(result).resolves.toBeUndefined()
  })

  test("blocklist_mode block still prompts and redacts", async () => {
    //#given
    const capture = { toasts: [] as ToastCall[] }
    const hook = createInputSecretGuardHook(mockCtx(capture), {
      enabled: true,
      mode: "prompt",
      blocklist_mode: "block",
      warnlist_mode: "prompt",
    })
    let err: Error | null = null
    //#when
    try {
      await hook["chat.message"](
        { sessionID: "s-block-mode" },
        { message: {}, parts: [{ type: "text", text: SYNTHETIC_AKIA }] },
      )
    } catch (e) {
      err = e as Error
    }
    //#then
    expect(err).not.toBeNull()
    expect(err!.message).not.toContain(SYNTHETIC_AKIA)
    expect(capture.toasts.length).toBe(1)
  })

  describe("skill content differential scan and advisory warn", () => {
    const builtinSkills = createBuiltinSkills({})
    const templateFor = (name: string): string => {
      const skill = builtinSkills.find((s) => s.name === name)
      if (!skill) throw new Error(`missing builtin skill: ${name}`)
      return skill.template
    }

    test("wrapped skill block plus blocklist secret in user text throws with redacted message", async () => {
      //#given
      const capture = { toasts: [] as ToastCall[] }
      const hook = createInputSecretGuardHook(mockCtx(capture), undefined)
      const text = wrapSkillContent(templateFor("review-work"), `do the task with ${SYNTHETIC_AKIA}`)
      let err: Error | null = null

      //#when
      try {
        await hook["chat.message"](
          { sessionID: "s-skill-blocklist" },
          { message: {}, parts: [{ type: "text", text }] },
        )
      } catch (e) {
        err = e as Error
      }

      //#then
      expect(err).not.toBeNull()
      expect(err!.message).toContain("Potential secret")
      expect(err!.message).not.toContain(SYNTHETIC_AKIA)
    })

    test("blocklist secret inside skill block still throws", async () => {
      //#given
      const hook = createInputSecretGuardHook(mockCtx(), undefined)
      const text = wrapSkillContent(`deploy with ${SYNTHETIC_AKIA}`, "do the task")
      let err: Error | null = null

      //#when
      try {
        await hook["chat.message"](
          { sessionID: "s-skill-inside-secret" },
          { message: {}, parts: [{ type: "text", text }] },
        )
      } catch (e) {
        err = e as Error
      }

      //#then
      expect(err).not.toBeNull()
      expect(err!.message).not.toContain(SYNTHETIC_AKIA)
    })

    test("unclosed leading skill marker does not exempt blocklist secret", async () => {
      //#given
      const hook = createInputSecretGuardHook(mockCtx(), undefined)
      const text = `${SKILL_CONTENT_OPEN_TAG}\nplease inspect ${SYNTHETIC_AKIA}`
      let err: Error | null = null

      //#when
      try {
        await hook["chat.message"](
          { sessionID: "s-skill-unclosed" },
          { message: {}, parts: [{ type: "text", text }] },
        )
      } catch (e) {
        err = e as Error
      }

      //#then
      expect(err).not.toBeNull()
      expect(err!.message).not.toContain(SYNTHETIC_AKIA)
    })

    test("warn-only finding is advisory: resolves, toasts, injects directive", async () => {
      //#given
      const capture = { toasts: [] as ToastCall[] }
      const hook = createInputSecretGuardHook(mockCtx(capture), undefined)
      const directive = createSystemDirective("INPUT_SECRET_GUARD")
      const parts = [{ type: "text", text: WARN_TEXT }]

      //#when
      const result = hook["chat.message"]({ sessionID: "s-advisory" }, { message: {}, parts })

      //#then
      await expect(result).resolves.toBeUndefined()
      expect(capture.toasts.length).toBe(1)
      expect(capture.toasts[0].level).toBe("warn")
      expect(capture.toasts[0].message).toContain("Potential secret")
      expect(capture.toasts[0].message).toContain("generic-secret-assignment")
      expect(capture.toasts[0].message).not.toContain("hunter2notarealsecretvalue123")
      expect(parts[0].text?.startsWith(WARN_TEXT)).toBe(true)
      expect(parts[0].text).toContain(directive)
      expect(parts[0].text).not.toContain("Blocked")
      expect(parts[0].text?.toLowerCase()).not.toContain("allow once")
    })

    test("advisory warn appends directive after original prompt so keyword detection still runs", async () => {
      //#given
      _resetForTesting()
      const capture = { toasts: [] as ToastCall[] }
      const guard = createInputSecretGuardHook(mockCtx(capture), undefined)
      const keywordHook = createKeywordDetectorHook(mockCtx(capture), new ContextCollector())
      const prompt = `search for ${WARN_TEXT}`
      const output = {
        message: {} as Record<string, unknown>,
        parts: [{ type: "text", text: prompt }],
      }

      //#when
      await guard["chat.message"]({ sessionID: "s-advisory-keyword" }, output)
      const guardText = output.parts[0].text ?? ""
      const directiveAfterGuard = isSystemDirective(extractPromptText(output.parts))
      await keywordHook["chat.message"]({ sessionID: "s-advisory-keyword" }, output)

      //#then
      expect(guardText.startsWith(prompt)).toBe(true)
      expect(guardText).toContain(createSystemDirective("INPUT_SECRET_GUARD"))
      expect(directiveAfterGuard).toBe(false)
      expect(output.parts[0].text).toContain("[search-mode]")
      expect(output.parts[0].text).toContain(WARN_TEXT)
    })

    test("advisory warn never populates pendingFindings: allow once and resend still resolve", async () => {
      //#given
      const capture = { toasts: [] as ToastCall[] }
      const hook = createInputSecretGuardHook(mockCtx(capture), undefined)
      const directive = createSystemDirective("INPUT_SECRET_GUARD")
      await hook["chat.message"](
        { sessionID: "s-advisory-resend" },
        { message: {}, parts: [{ type: "text", text: WARN_TEXT }] },
      )

      //#when
      const allowOnceResult = hook["chat.message"](
        { sessionID: "s-advisory-resend" },
        { message: {}, parts: [{ type: "text", text: "allow once" }] },
      )
      const resendParts = [{ type: "text", text: WARN_TEXT }]
      const resend = hook["chat.message"](
        { sessionID: "s-advisory-resend" },
        { message: {}, parts: resendParts },
      )

      //#then
      await expect(allowOnceResult).resolves.toBeUndefined()
      await expect(resend).resolves.toBeUndefined()
      expect(capture.toasts.length).toBe(2)
      expect(resendParts[0].text?.startsWith(WARN_TEXT)).toBe(true)
      expect(resendParts[0].text).toContain(directive)
    })

    test("mode block with warn-only finding resolves with advisory toast", async () => {
      //#given
      const capture = { toasts: [] as ToastCall[] }
      const hook = createInputSecretGuardHook(mockCtx(capture), {
        enabled: true,
        mode: "block",
        blocklist_mode: "prompt",
        warnlist_mode: "prompt",
      })
      const parts = [{ type: "text", text: WARN_TEXT }]

      //#when
      const result = hook["chat.message"](
        { sessionID: "s-advisory-block-mode" },
        { message: {}, parts },
      )

      //#then
      await expect(result).resolves.toBeUndefined()
      expect(capture.toasts.length).toBe(1)
      expect(capture.toasts[0].level).toBe("warn")
      expect(capture.toasts[0].message).toContain("Potential secret")
      expect(parts[0].text?.startsWith(WARN_TEXT)).toBe(true)
      expect(parts[0].text).toContain(createSystemDirective("INPUT_SECRET_GUARD"))
    })
  })
})
