/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MatrixxConfig } from "../../src/config"
import {
  clearMissionState,
  readMissionState,
  requestMissionStop,
  shouldContinueMission,
  writeMissionState,
} from "../../src/features/mission-state"
import { createMatrixLoopHook } from "../../src/hooks/matrix-loop/matrix-loop-hook"
import { createNiobeHook } from "../../src/hooks/niobe/niobe-hook"
import { createStopContinuationGuardHook } from "../../src/hooks/stop-continuation-guard/hook"
import { createChatMessageHandler } from "../../src/plugin/tool/chat-message"
import { createToolExecuteBeforeHandler } from "../../src/plugin/tool/tool-execute-before"

type PromptCall = { sessionID: string; text: string }

function createCtx(directory: string, promptCalls: PromptCall[]) {
  return {
    directory,
    session: {
      prompt: async (opts: { sessionID: string; parts: Array<{ type: string; text: string }> }) => {
        promptCalls.push({ sessionID: opts.sessionID, text: opts.parts[0]?.text ?? "" })
        return {}
      },
      context: async () => [],
      create: async () => ({ id: "verify-session" }),
      remove: async () => ({}),
    },
  } as never
}

function createChatHandler(directory: string, hooks: Record<string, unknown> = {}) {
  return createChatMessageHandler({
    ctx: { directory } as never,
    pluginConfig: {} as MatrixxConfig,
    firstMessageVariantGate: { shouldOverride: () => false, markApplied: () => {} },
    hooks: hooks as never,
  })
}

describe("continuation collapse into mission state", () => {
  let dir: string
  let promptCalls: PromptCall[]

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "matrixx-continuation-"))
    mkdirSync(join(dir, ".matrixx"), { recursive: true })
    promptCalls = []
  })

  afterEach(() => {
    clearMissionState(dir)
    rmSync(dir, { recursive: true, force: true })
  })

  test("matrix-loop idle continues through the single niobe injector and mission loop_counter", async () => {
    //#given a matrix loop started on a project directory
    const ctx = createCtx(dir, promptCalls)
    const loopHook = createMatrixLoopHook(ctx, {
      getTranscriptPath: () => join(dir, "nonexistent.jsonl"),
    })
    const niobeHook = createNiobeHook(ctx)
    expect(loopHook.startLoop("ses-1", "Build feature", { maxIterations: 5 })).toBe(true)

    //#then loop_counter + stop_requested live in mission.json, not private loop files
    const startedMission = readMissionState(dir)
    expect(startedMission?.mode).toBe("matrix-loop")
    expect(startedMission?.loop_counter).toBe(1)
    expect(startedMission?.stop_requested).toBe(false)
    expect(existsSync(join(dir, ".matrixx", "matrix-loop"))).toBe(false)
    expect(existsSync(join(dir, ".matrixx", "matrix-loop.local.md"))).toBe(false)

    //#when only the matrix-loop event handler runs on idle
    await loopHook.event({ type: "session.idle", data: { sessionID: "ses-1" } })

    //#then the matrix-loop handler does NOT independently inject a continuation prompt
    expect(promptCalls.length).toBe(0)
    expect(readMissionState(dir)?.loop_counter).toBe(2)

    //#when the single idle injector (niobe) handles the same idle event
    await niobeHook.handler({ type: "session.idle", data: { sessionID: "ses-1" } })

    //#then niobe injects the matrix-loop continuation from mission state
    expect(promptCalls.length).toBe(1)
    expect(promptCalls[0].sessionID).toBe("ses-1")
    expect(promptCalls[0].text).toContain("[SYSTEM DIRECTIVE: MATRIXX - MATRIX LOOP")
    expect(promptCalls[0].text).toContain("2/5")
    expect(promptCalls[0].text).toContain("Build feature")
  })

  test("stop_requested blocks loop increment and continuation", async () => {
    //#given an active matrix loop
    const ctx = createCtx(dir, promptCalls)
    const loopHook = createMatrixLoopHook(ctx, {
      getTranscriptPath: () => join(dir, "nonexistent.jsonl"),
    })
    const niobeHook = createNiobeHook(ctx)
    const guard = createStopContinuationGuardHook(ctx)
    expect(loopHook.startLoop("ses-1", "Build feature", { maxIterations: 5 })).toBe(true)

    //#when stop-continuation stops the session
    await guard.stop("ses-1")

    //#then stop_requested is the authority and shouldContinueMission refuses continuation
    const stoppedMission = readMissionState(dir)
    expect(stoppedMission?.stop_requested).toBe(true)
    expect(shouldContinueMission(stoppedMission!, false)).toBe(false)
    expect(guard.isStopped("ses-1")).toBe(true)

    //#when idle fires
    await loopHook.event({ type: "session.idle", data: { sessionID: "ses-1" } })
    await niobeHook.handler({ type: "session.idle", data: { sessionID: "ses-1" } })

    //#then the loop neither advances nor injects continuation
    expect(readMissionState(dir)?.loop_counter).toBe(1)
    expect(promptCalls.length).toBe(0)
  })

  test("a new user message clears stop_requested (chat.message)", async () => {
    //#given a mission with stop_requested set
    writeMissionState(dir, {
      active_plan: "",
      started_at: "2026-01-01T00:00:00.000Z",
      session_ids: ["ses-1"],
      plan_name: "",
      mission_id: "mission-unknown",
      mode: "matrix-loop",
      stage: "intake",
      loop_counter: 1,
      stop_requested: true,
      updated_at: "2026-01-01T00:00:00.000Z",
    })
    expect(readMissionState(dir)?.stop_requested).toBe(true)

    //#when a new user message arrives (hooks disabled, chat-message owns the clear)
    const handler = createChatHandler(dir)
    await handler(
      { sessionID: "ses-1" },
      { message: {}, parts: [{ type: "text", text: "continue please" }] },
    )

    //#then stop_requested is cleared via clearMissionStop
    expect(readMissionState(dir)?.stop_requested).toBe(false)
  })

  test("chat-message no longer contains the duplicate matrix-loop start detector", async () => {
    //#given a chat-message handler with a matrix-loop hook spy
    const starts: unknown[][] = []
    const handler = createChatHandler(dir, {
      matrixLoop: {
        startLoop: (...args: unknown[]) => {
          starts.push(args)
          return true
        },
        cancelLoop: () => true,
      },
    })

    //#when the matrix-loop template arrives as a user message
    await handler(
      { sessionID: "ses-1" },
      {
        message: {},
        parts: [
          {
            type: "text",
            text: 'You are starting a Matrix Loop...\n<user-task>"Build API"</user-task>',
          },
        ],
      },
    )

    //#then the duplicate detector is gone: no loop started from chat.message
    expect(starts.length).toBe(0)
  })

  test("tool.execute.before is the single loop-start detector and /rp-loop does not drive redpill", async () => {
    //#given a tool-execute-before handler with a matrix-loop hook spy
    const starts: unknown[][] = []
    const handler = createToolExecuteBeforeHandler({
      ctx: { directory: dir } as never,
      hooks: {
        matrixLoop: {
          startLoop: (...args: unknown[]) => {
            starts.push(args)
            return true
          },
          cancelLoop: () => true,
        },
      } as never,
    })

    //#when the user runs /rp-loop
    await handler(
      { tool: "slashcommand", sessionID: "ses-1", callID: "call-1" },
      { args: { command: '/rp-loop "Build API" --max-iterations=3' } },
    )

    //#then one loop starts without redpill:true driving the loop
    expect(starts.length).toBe(1)
    expect(starts[0][0]).toBe("ses-1")
    expect(starts[0][1]).toBe("Build API")
    const loopOptions = starts[0][2] as { maxIterations?: number; redpill?: boolean } | undefined
    expect(loopOptions?.maxIterations).toBe(3)
    expect(loopOptions?.redpill).toBeUndefined()
  })

  test("matrix-loop event handler respects stop_requested set directly on mission state", async () => {
    //#given an active loop that is then stopped directly in mission state
    const ctx = createCtx(dir, promptCalls)
    const loopHook = createMatrixLoopHook(ctx, {
      getTranscriptPath: () => join(dir, "nonexistent.jsonl"),
    })
    expect(loopHook.startLoop("ses-1", "Build feature", { maxIterations: 5 })).toBe(true)
    const mission = readMissionState(dir)!
    writeMissionState(dir, requestMissionStop(mission))

    //#when idle fires
    await loopHook.event({ type: "session.idle", data: { sessionID: "ses-1" } })

    //#then loop_counter is unchanged and no prompt is injected
    expect(readMissionState(dir)?.loop_counter).toBe(1)
    expect(promptCalls.length).toBe(0)
    expect(loopHook.getState()).toBeNull()
  })
})
