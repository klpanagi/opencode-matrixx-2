/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { resetNotifySink, setNotifySink } from "../../../src/shared/runtime/notify"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createMatrixLoopHook } from "../../../src/hooks/matrix-loop/matrix-loop-hook"
import { createNiobeHook } from "../../../src/hooks/niobe/niobe-hook"
import { clearState, readState, writeState } from "../../../src/hooks/matrix-loop/storage"
import type { MatrixLoopState } from "../../../src/hooks/matrix-loop/types"

function createInjector(ctx: Parameters<typeof createNiobeHook>[0]) {
  let now = 0
  return createNiobeHook(ctx, {
    nowMonotonic: () => {
      now += 6000
      return now
    },
  })
}

describe("matrix-loop", () => {
  const TEST_DIR = join(tmpdir(), `matrix-loop-test-${Date.now()}`)
  let promptCalls: Array<{ sessionID: string; text: string }>
  let toastCalls: Array<{ title: string; message: string; variant: string }>
  let messagesCalls: Array<{ sessionID: string }>
  let mockSessionMessages: Array<{ info?: { role?: string }; parts?: Array<{ type: string; text?: string }> }>
  let mockMessagesApiResponseShape: "data" | "array"

  function createMockMatrixxContext() {
    return {
      session: {
        prompt: async (opts: { sessionID: string; parts: Array<{ type: string; text: string }> }) => {
          promptCalls.push({
            sessionID: opts.sessionID,
            text: opts.parts[0].text,
          })
          return {}
        },
        context: async (opts: { sessionID: string }) => {
          messagesCalls.push({ sessionID: opts.sessionID })
          return mockSessionMessages
        },
      },
      directory: TEST_DIR,
    } as unknown as Parameters<typeof createMatrixLoopHook>[0]
  }

  beforeEach(() => {
    promptCalls = []
    toastCalls = []
    messagesCalls = []
    mockSessionMessages = []
    mockMessagesApiResponseShape = "data"
    setNotifySink((level, message) => {
      const separator = message.indexOf(": ")
      toastCalls.push({
        title: separator >= 0 ? message.slice(0, separator) : message,
        message: separator >= 0 ? message.slice(separator + 2) : message,
        variant: level === "warn" ? "warning" : level,
      })
    })

    if (!existsSync(TEST_DIR)) {
      mkdirSync(TEST_DIR, { recursive: true })
    }

    clearState(TEST_DIR)
  })

  afterEach(() => {
    clearState(TEST_DIR)
    resetNotifySink()
    if (existsSync(TEST_DIR)) {
      rmSync(TEST_DIR, { recursive: true, force: true })
    }
  })

  describe("storage", () => {
    test("should write and read state correctly", () => {
      // given - a state object
      const state: MatrixLoopState = {
        active: true,
        iteration: 1,
        max_iterations: 50,
        completion_promise: "DONE",
        started_at: "2025-12-30T01:00:00Z",
        prompt: "Build a REST API",
        session_id: "test-session-123",
      }

      // when - write and read state
      const writeSuccess = writeState(TEST_DIR, state)
      const readResult = readState(TEST_DIR)

      // then - state should match
      expect(writeSuccess).toBe(true)
      expect(readResult).not.toBeNull()
      expect(readResult?.active).toBe(true)
      expect(readResult?.iteration).toBe(1)
      expect(readResult?.max_iterations).toBe(50)
      expect(readResult?.completion_promise).toBe("DONE")
      expect(readResult?.prompt).toBe("Build a REST API")
      expect(readResult?.session_id).toBe("test-session-123")
    })

    test("should handle redpill field", () => {
      // given - a state object with redpill enabled
      const state: MatrixLoopState = {
        active: true,
        iteration: 1,
        max_iterations: 50,
        completion_promise: "DONE",
        started_at: "2025-12-30T01:00:00Z",
        prompt: "Build a REST API",
        session_id: "test-session-123",
        redpill: true,
      }

      // when - write and read state
      writeState(TEST_DIR, state)
      const readResult = readState(TEST_DIR)

      // then - redpill field should be preserved
      expect(readResult?.redpill).toBe(true)
    })

    test("should return null for non-existent state", () => {
      // given - no state file exists
      // when - read state
      const result = readState(TEST_DIR)

      // then - should return null
      expect(result).toBeNull()
    })

    test("should clear state correctly", () => {
      // given - existing state
      const state: MatrixLoopState = {
        active: true,
        iteration: 1,
        max_iterations: 50,
        completion_promise: "DONE",
        started_at: "2025-12-30T01:00:00Z",
        prompt: "Test prompt",
      }
      writeState(TEST_DIR, state)

      // when - clear state
      const clearSuccess = clearState(TEST_DIR)
      const readResult = readState(TEST_DIR)

      // then - state should be cleared
      expect(clearSuccess).toBe(true)
      expect(readResult).toBeNull()
    })

    test("should handle multiline prompts", () => {
      // given - state with multiline prompt
      const state: MatrixLoopState = {
        active: true,
        iteration: 1,
        max_iterations: 10,
        completion_promise: "FINISHED",
        started_at: "2025-12-30T02:00:00Z",
        prompt: "Build a feature\nwith multiple lines\nand requirements",
      }

      // when - write and read
      writeState(TEST_DIR, state)
      const readResult = readState(TEST_DIR)

      // then - multiline prompt preserved
      expect(readResult?.prompt).toBe("Build a feature\nwith multiple lines\nand requirements")
    })
  })

  describe("hook", () => {
    test("should start loop and write state", () => {
      // given - hook instance
      const hook = createMatrixLoopHook(createMockMatrixxContext())

      // when - start loop
      const success = hook.startLoop("session-123", "Build something", {
        maxIterations: 25,
        completionPromise: "FINISHED",
      })

      // then - state should be written
      expect(success).toBe(true)
      const state = hook.getState()
      expect(state?.active).toBe(true)
      expect(state?.iteration).toBe(1)
      expect(state?.max_iterations).toBe(25)
      expect(state?.completion_promise).toBe("FINISHED")
      expect(state?.prompt).toBe("Build something")
      expect(state?.session_id).toBe("session-123")
    })

    test("should accept redpill option in startLoop", () => {
      // given - hook instance
      const hook = createMatrixLoopHook(createMockMatrixxContext())

      // when - start loop with redpill
      hook.startLoop("session-123", "Build something", { redpill: true })

      // then - state should have redpill=true
      const state = hook.getState()
      expect(state?.redpill).toBe(true)
    })

    test("should handle missing redpill option in startLoop", () => {
      // given - hook instance
      const hook = createMatrixLoopHook(createMockMatrixxContext())

      // when - start loop without redpill
      hook.startLoop("session-123", "Build something")

      // then - state should have redpill=undefined
      const state = hook.getState()
      expect(state?.redpill).toBeUndefined()
    })

    test("should inject continuation when loop active and no completion detected", async () => {
      // given - active loop state
      const ctx = createMockMatrixxContext()
      const hook = createMatrixLoopHook(ctx)
      const niobeHook = createInjector(ctx)
      hook.startLoop("session-123", "Build a feature", { maxIterations: 10 })

      // when - session goes idle
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-123" },
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-123" } })

      // then - continuation should be injected
      expect(promptCalls.length).toBe(1)
      expect(promptCalls[0].sessionID).toBe("session-123")
      expect(promptCalls[0].text).toContain("[SYSTEM DIRECTIVE: MATRIXX - MATRIX LOOP")
      expect(promptCalls[0].text).toContain("Build a feature")
      expect(promptCalls[0].text).toContain("2/10")

      // then - iteration should be incremented
      const state = hook.getState()
      expect(state?.iteration).toBe(2)
    })

    test("should stop loop when max iterations reached", async () => {
      // given - loop at max iteration
      const hook = createMatrixLoopHook(createMockMatrixxContext())
      hook.startLoop("session-123", "Build something", { maxIterations: 2 })

      const state = hook.getState() as MatrixLoopState
      state.iteration = 2
      writeState(TEST_DIR, state)

      // when - session goes idle
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-123" },
      })

      // then - no continuation injected
      expect(promptCalls.length).toBe(0)

      // then - warning toast shown
      expect(toastCalls.length).toBe(1)
      expect(toastCalls[0].title).toBe("Matrix Loop Stopped")
      expect(toastCalls[0].variant).toBe("warning")

      // then - state should be cleared
      expect(hook.getState()).toBeNull()
    })

    test("should cancel loop via cancelLoop", () => {
      // given - active loop
      const hook = createMatrixLoopHook(createMockMatrixxContext())
      hook.startLoop("session-123", "Test task")

      // when - cancel loop
      const success = hook.cancelLoop("session-123")

      // then - loop cancelled
      expect(success).toBe(true)
      expect(hook.getState()).toBeNull()
    })

    test("should not cancel loop for different session", () => {
      // given - active loop for session-123
      const hook = createMatrixLoopHook(createMockMatrixxContext())
      hook.startLoop("session-123", "Test task")

      // when - try to cancel for different session
      const success = hook.cancelLoop("session-456")

      // then - cancel should fail
      expect(success).toBe(false)
      expect(hook.getState()).not.toBeNull()
    })

    test("should skip injection during recovery", async () => {
      // given - active loop and session in recovery
      const hook = createMatrixLoopHook(createMockMatrixxContext())
      hook.startLoop("session-123", "Test task")

      await hook.event({
        type: "session.error",
        data: { sessionID: "session-123", error: new Error("test") },
      })

      // when - session goes idle immediately
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-123" },
      })

      // then - no continuation injected
      expect(promptCalls.length).toBe(0)
    })

    test("should clear state on session deletion", async () => {
      // given - active loop
      const hook = createMatrixLoopHook(createMockMatrixxContext())
      hook.startLoop("session-123", "Test task")

      // when - session deleted
      await hook.event({
        type: "session.deleted",
        data: { info: { id: "session-123" } },
      })

      // then - state should be cleared
      expect(hook.getState()).toBeNull()
    })

    test("should not inject for different session than loop owner", async () => {
      // given - loop owned by session-123
      const hook = createMatrixLoopHook(createMockMatrixxContext())
      hook.startLoop("session-123", "Test task")

      // when - different session goes idle
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-456" },
      })

      // then - no continuation injected
      expect(promptCalls.length).toBe(0)
    })

    test("should clear orphaned state when original session no longer exists", async () => {
      // given - state file exists from a previous session that no longer exists
      const state: MatrixLoopState = {
        active: true,
        iteration: 3,
        max_iterations: 50,
        completion_promise: "DONE",
        started_at: "2025-12-30T01:00:00Z",
        prompt: "Build something",
        session_id: "orphaned-session-999", // This session no longer exists
      }
      writeState(TEST_DIR, state)

      // Mock sessionExists to return false for the orphaned session
      const hook = createMatrixLoopHook(createMockMatrixxContext(), {
        checkSessionExists: async (sessionID: string) => {
          // Orphaned session doesn't exist, current session does
          return sessionID !== "orphaned-session-999"
        },
      })

      // when - a new session goes idle (different from the orphaned session in state)
      await hook.event({
        type: "session.idle",
        data: { sessionID: "new-session-456" },
      })

      // then - orphaned state should be cleared
      expect(hook.getState()).toBeNull()
      // then - no continuation injected (state was cleared, not resumed)
      expect(promptCalls.length).toBe(0)
    })

    test("should NOT clear state when original session still exists (different active session)", async () => {
      // given - state file exists from a session that still exists
      const state: MatrixLoopState = {
        active: true,
        iteration: 2,
        max_iterations: 50,
        completion_promise: "DONE",
        started_at: "2025-12-30T01:00:00Z",
        prompt: "Build something",
        session_id: "active-session-123", // This session still exists
      }
      writeState(TEST_DIR, state)

      // Mock sessionExists to return true for the active session
      const hook = createMatrixLoopHook(createMockMatrixxContext(), {
        checkSessionExists: async (sessionID: string) => {
          // Original session still exists
          return sessionID === "active-session-123" || sessionID === "new-session-456"
        },
      })

      // when - a different session goes idle
      await hook.event({
        type: "session.idle",
        data: { sessionID: "new-session-456" },
      })

      // then - state should NOT be cleared (original session still active)
      expect(hook.getState()).not.toBeNull()
      expect(hook.getState()?.session_id).toBe("active-session-123")
      // then - no continuation injected (it's a different session's loop)
      expect(promptCalls.length).toBe(0)
    })

    test("should use default config values", () => {
      // given - hook with config
      const hook = createMatrixLoopHook(createMockMatrixxContext(), {
        config: {
          enabled: true,
          default_max_iterations: 200,
        },
      })

      // when - start loop without options
      hook.startLoop("session-123", "Test task")

      // then - should use config defaults
      const state = hook.getState()
      expect(state?.max_iterations).toBe(200)
    })

    test("should not inject when no loop is active", async () => {
      // given - no active loop
      const hook = createMatrixLoopHook(createMockMatrixxContext())

      // when - session goes idle
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-123" },
      })

      // then - no continuation injected
      expect(promptCalls.length).toBe(0)
    })

    test("should detect completion promise and stop loop", async () => {
      // given - active loop with transcript containing completion
      const transcriptPath = join(TEST_DIR, "transcript.jsonl")
      const hook = createMatrixLoopHook(createMockMatrixxContext(), {
        getTranscriptPath: () => transcriptPath,
      })
      hook.startLoop("session-123", "Build something", { completionPromise: "COMPLETE" })

      writeFileSync(transcriptPath, `${JSON.stringify({ type: "tool_result", tool_name: "write", tool_output: { output: "Task done <promise>COMPLETE</promise>" } })}\n`)

      // when - session goes idle (transcriptPath now derived from sessionID via getTranscriptPath)
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-123" },
      })

      // then - loop completed, no continuation
      expect(promptCalls.length).toBe(0)
      expect(toastCalls.some((t) => t.title === "Matrix Loop Complete!")).toBe(true)
      expect(hook.getState()).toBeNull()
    })

    test("should detect completion promise via session messages API", async () => {
      // given - active loop with assistant message containing completion promise
      mockSessionMessages = [
        { type: "user", content: [{ type: "text", text: "Build something" }] },
        { type: "assistant", content: [{ type: "text", text: "I have completed the task. <promise>API_DONE</promise>" }] },
      ]
      const hook = createMatrixLoopHook(createMockMatrixxContext(), {
        getTranscriptPath: () => join(TEST_DIR, "nonexistent.jsonl"),
      })
      hook.startLoop("session-123", "Build something", { completionPromise: "API_DONE" })

      // when - session goes idle
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-123" },
      })

      // then - loop completed via API detection, no continuation
      expect(promptCalls.length).toBe(0)
      expect(toastCalls.some((t) => t.title === "Matrix Loop Complete!")).toBe(true)
      expect(hook.getState()).toBeNull()

      // then - messages API was called with correct session ID
      expect(messagesCalls.length).toBe(1)
      expect(messagesCalls[0].sessionID).toBe("session-123")
    })

    test("should detect completion promise via session messages API when API returns array", async () => {
      // given - active loop with assistant message containing completion promise
      mockMessagesApiResponseShape = "array"
      mockSessionMessages = [
        { type: "user", content: [{ type: "text", text: "Build something" }] },
        { type: "assistant", content: [{ type: "text", text: "I have completed the task. <promise>API_DONE</promise>" }] },
      ]
      const hook = createMatrixLoopHook(createMockMatrixxContext(), {
        getTranscriptPath: () => join(TEST_DIR, "nonexistent.jsonl"),
      })
      hook.startLoop("session-123", "Build something", { completionPromise: "API_DONE" })

      // when - session goes idle
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-123" },
      })

      // then - loop completed via API detection, no continuation
      expect(promptCalls.length).toBe(0)
      expect(toastCalls.some((t) => t.title === "Matrix Loop Complete!")).toBe(true)
      expect(hook.getState()).toBeNull()

      // then - messages API was called with correct session ID
      expect(messagesCalls.length).toBe(1)
      expect(messagesCalls[0].sessionID).toBe("session-123")
    })

    test("should ignore completion promise in reasoning part via session messages API", async () => {
      //#given - active loop with assistant reasoning containing completion promise
      mockSessionMessages = [
        { type: "user", content: [{ type: "text", text: "Build something" }] },
        {
          type: "assistant",
          content: [
            { type: "reasoning", text: "I am done now. <promise>REASONING_DONE</promise>" },
          ],
        },
      ]
      const ctx = createMockMatrixxContext()
      const hook = createMatrixLoopHook(ctx, {
        getTranscriptPath: () => join(TEST_DIR, "nonexistent.jsonl"),
      })
      const niobeHook = createInjector(ctx)
      hook.startLoop("session-123", "Build something", {
        completionPromise: "REASONING_DONE",
        maxIterations: 10,
      })

      //#when - session goes idle
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-123" },
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-123" } })

      //#then - completion promise in reasoning is ignored, continuation injected
      expect(promptCalls.length).toBe(1)
      expect(toastCalls.some((t) => t.title === "Matrix Loop Complete!")).toBe(false)

      const state = hook.getState()
      expect(state).not.toBeNull()
      expect(state?.iteration).toBe(2)
    })

    test("should handle multiple iterations correctly", async () => {
      // given - active loop
      const ctx = createMockMatrixxContext()
      const hook = createMatrixLoopHook(ctx)
      const niobeHook = createInjector(ctx)
      hook.startLoop("session-123", "Build feature", { maxIterations: 5 })

      // when - multiple idle events
      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-123" } })
      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-123" } })

      // then - iteration incremented correctly
      expect(hook.getState()?.iteration).toBe(3)
      expect(promptCalls.length).toBe(2)
    })

    test("should include prompt and promise in continuation message", async () => {
      // given - loop with specific prompt and promise
      const ctx = createMockMatrixxContext()
      const hook = createMatrixLoopHook(ctx)
      const niobeHook = createInjector(ctx)
      hook.startLoop("session-123", "Create a calculator app", {
        completionPromise: "CALCULATOR_DONE",
        maxIterations: 10,
      })

      // when - session goes idle
      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-123" } })

      // then - continuation includes original task and promise
      expect(promptCalls[0].text).toContain("Create a calculator app")
      expect(promptCalls[0].text).toContain("<promise>CALCULATOR_DONE</promise>")
    })

    test("should clear loop state on user abort (MessageAbortedError)", async () => {
      // given - active loop
      const hook = createMatrixLoopHook(createMockMatrixxContext())
      hook.startLoop("session-123", "Build something")
      expect(hook.getState()).not.toBeNull()

      // when - user aborts (Ctrl+C)
      await hook.event({
        type: "session.error",
        data: {
          sessionID: "session-123",
          error: { name: "MessageAbortedError", message: "User aborted" },
        },
      })

      // then - loop state should be cleared immediately
      expect(hook.getState()).toBeNull()
    })

    test("should NOT set recovery mode on user abort", async () => {
      // given - active loop
      const ctx = createMockMatrixxContext()
      const hook = createMatrixLoopHook(ctx)
      const niobeHook = createInjector(ctx)
      hook.startLoop("session-123", "Build something")

      // when - user aborts (Ctrl+C)
      await hook.event({
        type: "session.error",
        data: {
          sessionID: "session-123",
          error: { name: "MessageAbortedError" },
        },
      })

      // Start a new loop
      hook.startLoop("session-123", "New task")

      // when - session goes idle immediately (should work, no recovery mode)
      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-123" } })

      // then - continuation should be injected (not blocked by recovery)
      expect(promptCalls.length).toBe(1)
    })

    test("should check last 3 assistant messages for completion", async () => {
      // given - multiple assistant messages, promise in recent (not last) assistant message
      mockSessionMessages = [
        { type: "user", content: [{ type: "text", text: "Start task" }] },
        { type: "assistant", content: [{ type: "text", text: "Working on it." }] },
        { type: "user", content: [{ type: "text", text: "Continue" }] },
        { type: "assistant", content: [{ type: "text", text: "Nearly there... <promise>DONE</promise>" }] },
        { type: "assistant", content: [{ type: "text", text: "(extra output after promise)" }] },
      ]
      const hook = createMatrixLoopHook(createMockMatrixxContext(), {
        getTranscriptPath: () => join(TEST_DIR, "nonexistent.jsonl"),
      })
      hook.startLoop("session-123", "Build something", { completionPromise: "DONE" })

      // when - session goes idle
      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })

      // then - loop should complete (promise found within last 3 assistant messages)
      expect(promptCalls.length).toBe(0)
      expect(toastCalls.some((t) => t.title === "Matrix Loop Complete!")).toBe(true)
      expect(hook.getState()).toBeNull()
    })

    test("should detect completion even if promise is older than last 3 assistant messages", async () => {
      // given - promise appears in an assistant message older than last 3
      mockSessionMessages = [
        { type: "user", content: [{ type: "text", text: "Start task" }] },
        { type: "assistant", content: [{ type: "text", text: "Promise early <promise>DONE</promise>" }] },
        { type: "assistant", content: [{ type: "text", text: "More work 1" }] },
        { type: "assistant", content: [{ type: "text", text: "More work 2" }] },
        { type: "assistant", content: [{ type: "text", text: "More work 3" }] },
      ]
      const hook = createMatrixLoopHook(createMockMatrixxContext(), {
        getTranscriptPath: () => join(TEST_DIR, "nonexistent.jsonl"),
      })
      hook.startLoop("session-123", "Build something", { completionPromise: "DONE" })

      // when - session goes idle
      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })

      // then - loop should complete (scans all assistant messages backwards)
      expect(promptCalls.length).toBe(0)
      expect(hook.getState()).toBeNull()
    })

    test("should allow starting new loop while previous loop is active (different session)", async () => {
      // given - active loop in session A
      const ctx = createMockMatrixxContext()
      const hook = createMatrixLoopHook(ctx)
      const niobeHook = createInjector(ctx)
      hook.startLoop("session-A", "First task", { maxIterations: 10 })
      expect(hook.getState()?.session_id).toBe("session-A")
      expect(hook.getState()?.prompt).toBe("First task")

      // when - start new loop in session B (without completing A)
      hook.startLoop("session-B", "Second task", { maxIterations: 20 })

      // then - state should be overwritten with session B's loop
      expect(hook.getState()?.session_id).toBe("session-B")
      expect(hook.getState()?.prompt).toBe("Second task")
      expect(hook.getState()?.max_iterations).toBe(20)
      expect(hook.getState()?.iteration).toBe(1)

      // when - session B goes idle
      await hook.event({
         type: "session.idle", data: { sessionID: "session-B" } ,
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-B" } })

      // then - continuation should be injected for session B
      expect(promptCalls.length).toBe(1)
      expect(promptCalls[0].sessionID).toBe("session-B")
      expect(promptCalls[0].text).toContain("Second task")
      expect(promptCalls[0].text).toContain("2/20")

      // then - iteration incremented
      expect(hook.getState()?.iteration).toBe(2)
    })

    test("should allow starting new loop in same session (restart)", async () => {
      // given - active loop in session A at iteration 5
      const ctx = createMockMatrixxContext()
      const hook = createMatrixLoopHook(ctx)
      const niobeHook = createInjector(ctx)
      hook.startLoop("session-A", "First task", { maxIterations: 10 })
      
      // Simulate some iterations
      await hook.event({
         type: "session.idle", data: { sessionID: "session-A" } ,
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-A" } })
      await hook.event({
         type: "session.idle", data: { sessionID: "session-A" } ,
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-A" } })
      expect(hook.getState()?.iteration).toBe(3)
      expect(promptCalls.length).toBe(2)

      // when - start NEW loop in same session (restart)
      hook.startLoop("session-A", "Restarted task", { maxIterations: 50 })

      // then - state should be reset to iteration 1 with new prompt
      expect(hook.getState()?.session_id).toBe("session-A")
      expect(hook.getState()?.prompt).toBe("Restarted task")
      expect(hook.getState()?.max_iterations).toBe(50)
      expect(hook.getState()?.iteration).toBe(1)

      // when - session goes idle
      promptCalls = [] // Reset to check new continuation
      await hook.event({
         type: "session.idle", data: { sessionID: "session-A" } ,
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-A" } })

      // then - continuation should use new task
      expect(promptCalls.length).toBe(1)
      expect(promptCalls[0].text).toContain("Restarted task")
      expect(promptCalls[0].text).toContain("2/50")
    })

    test("should NOT detect completion from user message in transcript (issue #622)", async () => {
      // given - transcript contains user message with template text that includes completion promise
      // This reproduces the bug where the MATRIX_LOOP_LOOP_TEMPLATE instructional text
      // containing `<promise>DONE</promise>` is recorded as a user message and
      // falsely triggers completion detection
      const transcriptPath = join(TEST_DIR, "transcript.jsonl")
      const templateText = `You are starting a Matrix Loop...
Output <promise>DONE</promise> when fully complete`
      const userEntry = JSON.stringify({
        type: "user",
        timestamp: new Date().toISOString(),
        content: templateText,
      })
      writeFileSync(transcriptPath, `${userEntry}\n`)

      const ctx = createMockMatrixxContext()
      const hook = createMatrixLoopHook(ctx, {
        getTranscriptPath: () => transcriptPath,
      })
      const niobeHook = createInjector(ctx)
      hook.startLoop("session-123", "Build something", { completionPromise: "DONE" })

      // when - session goes idle
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-123" },
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-123" } })

      // then - loop should CONTINUE (user message completion promise is instructional, not actual)
      expect(promptCalls.length).toBe(1)
      expect(hook.getState()?.iteration).toBe(2)
    })

    test("should NOT detect completion from continuation prompt in transcript (issue #622)", async () => {
      // given - transcript contains continuation prompt (also a user message) with completion promise
      const transcriptPath = join(TEST_DIR, "transcript.jsonl")
      const continuationText = `MATRIX_LOOP LOOP 2/100
When FULLY complete, output: <promise>DONE</promise>
Original task: Build something`
      const userEntry = JSON.stringify({
        type: "user",
        timestamp: new Date().toISOString(),
        content: continuationText,
      })
      writeFileSync(transcriptPath, `${userEntry}\n`)

      const ctx = createMockMatrixxContext()
      const hook = createMatrixLoopHook(ctx, {
        getTranscriptPath: () => transcriptPath,
      })
      const niobeHook = createInjector(ctx)
      hook.startLoop("session-123", "Build something", { completionPromise: "DONE" })

      // when - session goes idle
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-123" },
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-123" } })

      // then - loop should CONTINUE (continuation prompt text is not actual completion)
      expect(promptCalls.length).toBe(1)
      expect(hook.getState()?.iteration).toBe(2)
    })

    test("should detect completion from tool_result entry in transcript", async () => {
      // given - transcript contains a tool_result with completion promise
      const transcriptPath = join(TEST_DIR, "transcript.jsonl")
      const toolResultEntry = JSON.stringify({
        type: "tool_result",
        timestamp: new Date().toISOString(),
        tool_name: "write",
        tool_input: {},
        tool_output: { output: "Task complete! <promise>DONE</promise>" },
      })
      writeFileSync(transcriptPath, `${toolResultEntry}\n`)

      const hook = createMatrixLoopHook(createMockMatrixxContext(), {
        getTranscriptPath: () => transcriptPath,
      })
      hook.startLoop("session-123", "Build something", { completionPromise: "DONE" })

      // when - session goes idle
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-123" },
      })

      // then - loop should complete (tool_result contains actual completion output)
      expect(promptCalls.length).toBe(0)
      expect(toastCalls.some((t) => t.title === "Matrix Loop Complete!")).toBe(true)
      expect(hook.getState()).toBeNull()
    })

    test("should check transcript BEFORE API to optimize performance", async () => {
      // given - transcript has completion promise
      const transcriptPath = join(TEST_DIR, "transcript.jsonl")
      writeFileSync(transcriptPath, `${JSON.stringify({ type: "tool_result", tool_name: "write", tool_output: { output: "<promise>DONE</promise>" } })}\n`)
      mockSessionMessages = [
        { type: "assistant", content: [{ type: "text", text: "No promise here" }] },
      ]
      const hook = createMatrixLoopHook(createMockMatrixxContext(), {
        getTranscriptPath: () => transcriptPath,
      })
      hook.startLoop("session-123", "Build something", { completionPromise: "DONE" })

      // when - session goes idle
      await hook.event({
        type: "session.idle",
        data: { sessionID: "session-123" },
      })

      // then - should complete via transcript (API not called when transcript succeeds)
      expect(promptCalls.length).toBe(0)
      expect(hook.getState()).toBeNull()
      // API should NOT be called since transcript found completion
      expect(messagesCalls.length).toBe(0)
    })

    test("should show redpill completion toast", async () => {
      // given - hook with redpill mode and completion in transcript
      const transcriptPath = join(TEST_DIR, "transcript.jsonl")
      const hook = createMatrixLoopHook(createMockMatrixxContext(), {
        getTranscriptPath: () => transcriptPath,
      })
      writeFileSync(transcriptPath, `${JSON.stringify({ type: "tool_result", tool_name: "write", tool_output: { output: "<promise>DONE</promise>" } })}\n`)
      hook.startLoop("test-id", "Build API", { redpill: true })

      // when - idle event triggered
      await hook.event({  type: "session.idle", data: { sessionID: "test-id" }  })

      // then - redpill toast shown
      const completionToast = toastCalls.find(t => t.title === "REDPILL LOOP COMPLETE!")
      expect(completionToast).toBeDefined()
      expect(completionToast?.message).toMatch(/JUST rp rp!/)
    })

    test("should show regular completion toast when redpill disabled", async () => {
      // given - hook without redpill
      const transcriptPath = join(TEST_DIR, "transcript.jsonl")
      const hook = createMatrixLoopHook(createMockMatrixxContext(), {
        getTranscriptPath: () => transcriptPath,
      })
      writeFileSync(transcriptPath, `${JSON.stringify({ type: "tool_result", tool_name: "write", tool_output: { output: "<promise>DONE</promise>" } })}\n`)
      hook.startLoop("test-id", "Build API")

      // when - idle event triggered
      await hook.event({  type: "session.idle", data: { sessionID: "test-id" }  })

      // then - regular toast shown
      expect(toastCalls.some(t => t.title === "Matrix Loop Complete!")).toBe(true)
    })

    test("should prepend redpill to continuation prompt when redpill=true", async () => {
      // given - hook with redpill mode enabled
      const ctx = createMockMatrixxContext()
      const hook = createMatrixLoopHook(ctx)
      const niobeHook = createInjector(ctx)
      hook.startLoop("session-123", "Build API", { redpill: true })

      // when - session goes idle (continuation triggered)
      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-123" } })

      // then - prompt should start with "redpill "
      expect(promptCalls.length).toBe(1)
      expect(promptCalls[0].text).toMatch(/^redpill /)
    })

    test("should NOT prepend redpill to continuation prompt when redpill=false", async () => {
      // given - hook without redpill mode
      const ctx = createMockMatrixxContext()
      const hook = createMatrixLoopHook(ctx)
      const niobeHook = createInjector(ctx)
      hook.startLoop("session-123", "Build API")

      // when - session goes idle (continuation triggered)
      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-123" } })

      // then - prompt should NOT start with "redpill "
      expect(promptCalls.length).toBe(1)
      expect(promptCalls[0].text).not.toMatch(/^redpill /)
    })
  })

  describe("completion verification", () => {
    let sessionCreateCalls: Array<{ parentID?: string; title?: string }>
    let verificationMessages: Array<{ info?: { role?: string }; parts?: Array<{ type: string; text?: string }> }>
    let sessionDeleteCalls: Array<{ id: string }>

    function createVerificationMockMatrixxContext() {
      sessionCreateCalls = []
      verificationMessages = []
      sessionDeleteCalls = []

      return {
        session: {
          prompt: async (opts: { sessionID: string; parts: Array<{ type: string; text: string }> }) => {
            promptCalls.push({
              sessionID: opts.sessionID,
              text: opts.parts[0].text,
            })
            return {}
          },
          context: async (opts: { sessionID: string }) => {
            messagesCalls.push({ sessionID: opts.sessionID })
            if (opts.sessionID === "verify-session-1") {
              return verificationMessages
            }
            return mockSessionMessages
          },
          create: async (opts: { parentID?: string; title?: string }) => {
            sessionCreateCalls.push({ parentID: opts.parentID, title: opts.title })
            return { id: "verify-session-1" }
          },
          remove: async (opts: { sessionID: string }) => {
            sessionDeleteCalls.push({ id: opts.sessionID })
            return {}
          },
        },
        directory: TEST_DIR,
      } as unknown as Parameters<typeof createMatrixLoopHook>[0]
    }

    //#given redpill loop with verification enabled and completion detected (H4: tag in preFetchedMessages)
    //#when session goes idle
    //#then verifyCompletion is called before clearing state
    test("should call verification before clearing state on redpill completion", async () => {
      mockSessionMessages = [
        {
          type: "assistant",
          content: [{ type: "text", text: "<promise>DONE</promise> <verification>PASS</verification>" }],
        },
      ]
      const mockInput = createVerificationMockMatrixxContext()
      const hook = createMatrixLoopHook(mockInput, {
        getTranscriptPath: () => join(TEST_DIR, "nonexistent.jsonl"),
        verification: { enabled: true, timeoutMs: 1000 },
      })
      hook.startLoop("session-123", "Build API", { redpill: true })

      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })

      expect(sessionCreateCalls.length).toBe(0)
      expect(hook.getState()).toBeNull()
      expect(toastCalls.some((t) => t.title === "REDPILL LOOP COMPLETE!")).toBe(true)
    })

    //#given verification returns verified=true (H4: tag present in preFetchedMessages)
    //#when completion flow runs
    //#then state is cleared and success toast shown
    test("should clear state and show toast when verification passes", async () => {
      mockSessionMessages = [
        {
          type: "assistant",
          content: [{ type: "text", text: "<promise>DONE</promise> <verification>PASS</verification>" }],
        },
      ]
      const mockInput = createVerificationMockMatrixxContext()
      const hook = createMatrixLoopHook(mockInput, {
        getTranscriptPath: () => join(TEST_DIR, "nonexistent.jsonl"),
        verification: { enabled: true, timeoutMs: 1000 },
      })
      hook.startLoop("session-123", "Build API")

      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })

      expect(hook.getState()).toBeNull()
      expect(toastCalls.some((t) => t.title === "Matrix Loop Complete!")).toBe(true)
    })

    //#given verification returns verified=false (H4: FAIL tag in preFetchedMessages)
    //#when completion flow runs
    //#then state is NOT cleared, iteration increments, continuation injected with feedback
    test("should NOT clear state when verification fails, inject continuation with feedback", async () => {
      mockSessionMessages = [
        {
          type: "assistant",
          content: [
            {
              type: "text",
              text: "<promise>DONE</promise> <verification>FAIL: Tests are not passing</verification>",
            },
          ],
        },
      ]
      const mockInput = createVerificationMockMatrixxContext()
      const hook = createMatrixLoopHook(mockInput, {
        getTranscriptPath: () => join(TEST_DIR, "nonexistent.jsonl"),
        verification: { enabled: true, timeoutMs: 1000 },
      })
      const niobeHook = createInjector(mockInput)
      hook.startLoop("session-123", "Build API")

      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-123" } })

      expect(hook.getState()).not.toBeNull()
      expect(hook.getState()?.iteration).toBe(2)
      expect(hook.getState()?.verification_failed_count).toBe(1)
      const continuationPrompt = promptCalls.find((p) => p.sessionID === "session-123")
      expect(continuationPrompt).toBeDefined()
      expect(continuationPrompt?.text).toContain("Tests are not passing")
    })

    //#given verification fails maxRetries times
    //#when completion flow runs
    //#then state is force-cleared with warning toast
    test("should force-clear state after maxRetries verification failures", async () => {
      mockSessionMessages = [
        { type: "assistant", content: [{ type: "text", text: "<promise>DONE</promise>" }] },
      ]
      const mockInput = createVerificationMockMatrixxContext()
      verificationMessages = [
        {
          type: "assistant",
          content: [{ type: "text", text: "<verification>FAIL: Still broken</verification>" }],
        },
      ]
      const hook = createMatrixLoopHook(mockInput, {
        getTranscriptPath: () => join(TEST_DIR, "nonexistent.jsonl"),
        verification: { enabled: true, maxRetries: 2, timeoutMs: 1000 },
      })
      hook.startLoop("session-123", "Build API")

      const state = hook.getState() as MatrixLoopState
      state.verification_failed_count = 2
      writeState(TEST_DIR, state)

      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })

      expect(hook.getState()).toBeNull()
      expect(toastCalls.some((t) => t.variant === "warning" && t.message.includes("verification"))).toBe(true)
    })

    //#given regular (non-redpill) loop with verification not explicitly enabled
    //#when completion detected
    //#then verification is skipped (disabled by default for non-redpill)
    test("should skip verification for regular loops when not explicitly enabled", async () => {
      mockSessionMessages = [
        { type: "assistant", content: [{ type: "text", text: "<promise>DONE</promise>" }] },
      ]
      const hook = createMatrixLoopHook(createVerificationMockMatrixxContext(), {
        getTranscriptPath: () => join(TEST_DIR, "nonexistent.jsonl"),
      })
      hook.startLoop("session-123", "Build API")

      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })

      expect(sessionCreateCalls.length).toBe(0)
      expect(hook.getState()).toBeNull()
      expect(toastCalls.some((t) => t.title === "Matrix Loop Complete!")).toBe(true)
    })
  })

  describe("API timeout protection", () => {
    test("should not hang when session.messages() throws", async () => {
      // given - API that throws (simulates timeout error)
      let apiCallCount = 0
      const errorMock = {
        ...createMockMatrixxContext(),
        session: {
          ...createMockMatrixxContext().session,
          context: async () => {
            apiCallCount++
            throw new Error("API timeout")
          },
        },
      }
      const hook = createMatrixLoopHook(errorMock as Parameters<typeof createMatrixLoopHook>[0], {
        getTranscriptPath: () => join(TEST_DIR, "nonexistent.jsonl"),
        apiTimeout: 100,
      })
      const niobeHook = createInjector(errorMock as Parameters<typeof createNiobeHook>[0])
      hook.startLoop("session-123", "Build something")

      // when - session goes idle (API will throw)
      const startTime = Date.now()
      await hook.event({
         type: "session.idle", data: { sessionID: "session-123" } ,
      })
      await niobeHook.handler({ type: "session.idle", data: { sessionID: "session-123" } })
      const elapsed = Date.now() - startTime

      // then - should complete quickly (not hang for 10s)
      expect(elapsed).toBeLessThan(6000)
      // then - loop should continue (API error = no completion detected)
      expect(promptCalls.length).toBe(1)
      expect(apiCallCount).toBeGreaterThan(0)
    })
  })
})
