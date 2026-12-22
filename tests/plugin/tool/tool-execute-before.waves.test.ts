/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createToolExecuteBeforeHandler } from "../../../src/plugin/tool/tool-execute-before"

type CreatedHooks = Parameters<typeof createToolExecuteBeforeHandler>[0]["hooks"]
type HandlerCtx = Parameters<typeof createToolExecuteBeforeHandler>[0]["ctx"]
type HandlerOutput = { args: Record<string, unknown>; message?: string }

const SOURCE_PATH = join(
  import.meta.dir,
  "../../../src/plugin/tool/tool-execute-before.ts",
)

function createCtx(): HandlerCtx {
  return { session: { context: async () => [] } } as unknown as HandlerCtx
}

describe("tool.execute.before — precomputed wave tables", () => {
  test("handler source precomputes wave descriptors instead of per-call wave allocation", () => {
    //#given
    const source = readFileSync(SOURCE_PATH, "utf8")

    //#then — the old per-call wave-1 Record + key/value views are gone
    expect(source).not.toMatch(/Object\.keys\(\s*wave1Hooks\s*\)/)
    expect(source).not.toMatch(/Object\.values\(\s*wave1Hooks\s*\)/)
    expect(source).not.toMatch(/const\s+wave1Hooks\s*:/)
    //#then — the wave-2 array literal is not rebuilt on every call
    expect(source).not.toMatch(/await\s+Promise\.all\(\s*\[/)
    //#then — both wave tables are precomputed once at handler creation
    expect(source).toMatch(/const\s+wave1Descriptors\b/)
    expect(source).toMatch(/const\s+wave2Descriptors\b/)
  })

  test("wave-1 rejection logs hook name, tool, callID, and error while siblings still run", async () => {
    //#given
    const logDir = mkdtempSync(join(tmpdir(), "matrixx-wave1-log-"))
    const logFile = join(logDir, "matrixx.log")
    const previousLogFile = process.env.MATRIXX_LOG_FILE
    process.env.MATRIXX_LOG_FILE = logFile
    const ran: string[] = []
    const hooks = {
      qualityGate: {
        "tool.execute.before": async () => {
          ran.push("qualityGate")
          throw "quality-gate-boom"
        },
      },
      commentChecker: {
        "tool.execute.before": async () => {
          ran.push("commentChecker")
        },
      },
    } as unknown as CreatedHooks

    try {
      const handler = createToolExecuteBeforeHandler({ ctx: createCtx(), hooks })
      const input = { tool: "read", sessionID: "ses_wave_log", callID: "call_wave_log" }
      const output = { args: { filePath: "src/index.ts" } as Record<string, unknown> }

      //#when
      await expect(handler(input, output)).resolves.toBeUndefined()

      //#then — sibling wave-1 hooks still ran
      expect(ran).toContain("qualityGate")
      expect(ran).toContain("commentChecker")

      //#then — log payload matches the pre-refactor shape
      const lines = readFileSync(logFile, "utf8").trim().split("\n")
      const line = lines.find((entry) => entry.includes("wave-1 hook rejected"))
      expect(line).toBeDefined()
      const jsonStart = (line as string).indexOf("{")
      const payload = JSON.parse((line as string).slice(jsonStart))
      expect(payload).toEqual({
        hook: "qualityGate",
        tool: "read",
        callID: "call_wave_log",
        error: "quality-gate-boom",
      })
    } finally {
      if (previousLogFile === undefined) {
        delete process.env.MATRIXX_LOG_FILE
      } else {
        process.env.MATRIXX_LOG_FILE = previousLogFile
      }
      rmSync(logDir, { recursive: true, force: true })
    }
  })

  test("wave-2 Promise.all propagates the first guard rejection and skips wave 3", async () => {
    //#given
    const ran: string[] = []
    const hooks = {
      secretLeakGuard: {
        "tool.execute.before": async () => {
          ran.push("secretLeakGuard")
          throw new Error("first-wave-2-guard")
        },
      },
      envFileWriteGuard: {
        "tool.execute.before": async () => {
          ran.push("envFileWriteGuard")
          throw new Error("second-wave-2-guard")
        },
      },
      rtkBashRewriter: {
        "tool.execute.before": async () => {
          ran.push("rtkBashRewriter")
        },
      },
    } as unknown as CreatedHooks
    const handler = createToolExecuteBeforeHandler({ ctx: createCtx(), hooks })
    const input = { tool: "bash", sessionID: "ses_wave2", callID: "call_wave2" }
    const output = { args: {} as Record<string, unknown> }

    //#when
    const run = handler(input, output)

    //#then — first array-order rejection wins; wave 3 never starts
    await expect(run).rejects.toThrow("first-wave-2-guard")
    expect(ran).toContain("secretLeakGuard")
    expect(ran).toContain("envFileWriteGuard")
    expect(ran).not.toContain("rtkBashRewriter")
  })

  test("wave-3 runs serially in documented order with subagentPolicy before softwareDevEnforcement", async () => {
    //#given
    const order: string[] = []
    let backgroundSeenByEnforcement: boolean | undefined
    const hooks = {
      oracleMdOnly: {
        "tool.execute.before": async () => {
          order.push("oracleMdOnly")
        },
      },
      rtkBashRewriter: {
        "tool.execute.before": async () => {
          order.push("rtkBashRewriter")
        },
      },
      nonInteractiveEnv: {
        "tool.execute.before": async () => {
          order.push("nonInteractiveEnv")
        },
      },
      bashFileReadGuard: {
        "tool.execute.before": async () => {
          order.push("bashFileReadGuard")
        },
      },
      mouseNotepad: {
        "tool.execute.before": async () => {
          order.push("mouseNotepad")
        },
      },
      niobeHook: {
        "tool.execute.before": async () => {
          order.push("niobeHook")
        },
      },
      softwareDevEnforcement: {
        "tool.execute.before": async (
          _input: unknown,
          output: { args: Record<string, unknown> },
        ) => {
          order.push("softwareDevEnforcement")
          backgroundSeenByEnforcement = Object.hasOwn(output.args, "background")
        },
      },
    } as unknown as CreatedHooks
    const handler = createToolExecuteBeforeHandler({
      ctx: createCtx(),
      hooks,
      subagentPolicy: { log: () => {} },
    })
    const input = { tool: "subagent", sessionID: "ses_wave3", callID: "call_wave3" }
    const output = { args: { prompt: "do it", background: true } as Record<string, unknown> }

    //#when
    await handler(input, output)

    //#then
    expect(order).toEqual([
      "oracleMdOnly",
      "rtkBashRewriter",
      "nonInteractiveEnv",
      "bashFileReadGuard",
      "oracleMdOnly",
      "mouseNotepad",
      "niobeHook",
      "softwareDevEnforcement",
    ])
    expect(backgroundSeenByEnforcement).toBe(false)
    expect("background" in output.args).toBe(false)
  })

  test("wave-3 rejection short-circuits the remaining serial hooks", async () => {
    //#given
    const order: string[] = []
    const hooks = {
      oracleMdOnly: {
        "tool.execute.before": async () => {
          order.push("oracleMdOnly")
        },
      },
      rtkBashRewriter: {
        "tool.execute.before": async () => {
          order.push("rtkBashRewriter")
        },
      },
      nonInteractiveEnv: {
        "tool.execute.before": async () => {
          order.push("nonInteractiveEnv")
          throw new Error("wave-3-stop")
        },
      },
      bashFileReadGuard: {
        "tool.execute.before": async () => {
          order.push("bashFileReadGuard")
        },
      },
      mouseNotepad: {
        "tool.execute.before": async () => {
          order.push("mouseNotepad")
        },
      },
      niobeHook: {
        "tool.execute.before": async () => {
          order.push("niobeHook")
        },
      },
      softwareDevEnforcement: {
        "tool.execute.before": async () => {
          order.push("softwareDevEnforcement")
        },
      },
    } as unknown as CreatedHooks
    const handler = createToolExecuteBeforeHandler({ ctx: createCtx(), hooks })
    const input = { tool: "bash", sessionID: "ses_wave3_stop", callID: "call_wave3_stop" }
    const output = { args: { command: "echo hi" } as Record<string, unknown> }

    //#when
    const run = handler(input, output)

    //#then
    await expect(run).rejects.toThrow("wave-3-stop")
    expect(order).toEqual(["oracleMdOnly", "rtkBashRewriter", "nonInteractiveEnv"])
    expect(order).not.toContain("bashFileReadGuard")
    expect(order).not.toContain("mouseNotepad")
    expect(order).not.toContain("niobeHook")
    expect(order).not.toContain("softwareDevEnforcement")
  })

  test("preexistingMessage captured after wave 2 is merged after wave 3", async () => {
    //#given
    const hooks = {
      contextModeEnforcer: {
        "tool.execute.before": async (_input: unknown, output: { message?: string }) => {
          output.message = "[wave2-enforcer]"
        },
      },
      bashFileReadGuard: {
        "tool.execute.before": async (_input: unknown, output: { message?: string }) => {
          output.message = "[wave3-guard]"
        },
      },
    } as unknown as CreatedHooks
    const handler = createToolExecuteBeforeHandler({ ctx: createCtx(), hooks })
    const input = { tool: "bash", sessionID: "ses_merge", callID: "call_merge" }
    const output: HandlerOutput = { args: { command: "cat foo.ts" } }

    //#when
    await handler(input, output)

    //#then
    expect(output.message).toBe("[wave2-enforcer]\n\n[wave3-guard]")
  })
})
