import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createMissionState, readMissionState, writeMissionState } from "../../../src/features/mission-state"
import { createStopContinuationGuardHook } from "../../../src/hooks/stop-continuation-guard/hook"

describe("stop-continuation-guard", () => {
  let directory: string

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "stop-continuation-guard-"))
  })

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true })
  })

  function createMockMatrixxContext(dir = directory) {
    return {
      session: {
        context: async () => [],
      },
      directory: dir,
    } as never
  }

  function seedMission(sessionIDs: string[]): void {
    const state = {
      ...createMissionState("", sessionIDs[0] ?? ""),
      session_ids: sessionIDs,
    }
    writeMissionState(directory, state)
  }

  test("should mark session as stopped", async () => {
    // given - a mission state with no stop requested
    seedMission(["test-session-1"])
    const guard = createStopContinuationGuardHook(createMockMatrixxContext())
    const sessionID = "test-session-1"

    // when - we stop continuation for the session
    await guard.stop(sessionID)

    // then - stop_requested is set on mission state and the session is reported stopped
    expect(readMissionState(directory)?.stop_requested).toBe(true)
    expect(guard.isStopped(sessionID)).toBe(true)
  })

  test("should return false for non-stopped sessions", () => {
    // given - a guard and a mission without stop_requested
    seedMission(["test-session-1"])
    const guard = createStopContinuationGuardHook(createMockMatrixxContext())

    // when - we check a session that was never stopped
    expect(guard.isStopped("non-existent-session")).toBe(false)
    expect(readMissionState(directory)?.stop_requested).toBe(false)
  })

  test("should clear stopped state for a session", async () => {
    // given - a session that was stopped
    seedMission(["test-session-2"])
    const guard = createStopContinuationGuardHook(createMockMatrixxContext())
    const sessionID = "test-session-2"
    await guard.stop(sessionID)

    // when - we clear the session
    guard.clear(sessionID)

    // then - mission stop_requested is cleared and session no longer stopped
    expect(readMissionState(directory)?.stop_requested).toBe(false)
    expect(guard.isStopped(sessionID)).toBe(false)
  })

  test("stop_requested is mission-scoped, not per-session", async () => {
    // given - a mission spanning multiple sessions
    seedMission(["session-1", "session-2", "session-3"])
    const guard = createStopContinuationGuardHook(createMockMatrixxContext())

    // when - we stop one session
    await guard.stop("session-1")

    // then - the single mission stop flag governs all sessions (no per-session Map authority)
    expect(guard.isStopped("session-1")).toBe(true)
    expect(guard.isStopped("session-2")).toBe(true)
    expect(guard.isStopped("session-3")).toBe(true)
    expect(readMissionState(directory)?.stop_requested).toBe(true)
  })

  test("should clear mission stop state on session.deleted event", async () => {
    // given - a session that was stopped
    seedMission(["test-session-3"])
    const guard = createStopContinuationGuardHook(createMockMatrixxContext())
    const sessionID = "test-session-3"
    await guard.stop(sessionID)

    // when - session is deleted
    await guard.event({
      type: "session.deleted",
      data: { info: { id: sessionID } },
    })

    // then - mission stop flag is cleared and session is no longer stopped
    expect(readMissionState(directory)?.stop_requested).toBe(false)
    expect(guard.isStopped(sessionID)).toBe(false)
  })

  test("session.deleted clears the single mission stop flag", async () => {
    // given - a stopped mission spanning two sessions
    seedMission(["session-keep", "session-delete"])
    const guard = createStopContinuationGuardHook(createMockMatrixxContext())
    await guard.stop("session-keep")

    // when - one session is deleted
    await guard.event({
      type: "session.deleted",
      data: { info: { id: "session-delete" } },
    })

    // then - the mission-scoped stop flag is cleared
    expect(readMissionState(directory)?.stop_requested).toBe(false)
    expect(guard.isStopped("session-keep")).toBe(false)
  })

  test("stopBounded sets stop_requested and preserves the deadline path", async () => {
    // given - a mission-capable session with an unsettled background task
    seedMission(["test-session-bounded"])
    const disarmed: string[] = []
    const guard = createStopContinuationGuardHook(createMockMatrixxContext(), {
      pendingIdsForSession: () => ["task-1"],
      disarmTask: (taskId) => disarmed.push(taskId),
      stopDeadlineMs: 5,
    })

    // when - stopBounded runs and the deadline is exceeded
    await expect(guard.stopBounded("test-session-bounded")).rejects.toThrow(
      "Stop deadline exceeded",
    )

    // then - stop_requested is set before cancellation and the deadline disarm ran
    expect(readMissionState(directory)?.stop_requested).toBe(true)
    expect(disarmed).toContain("task-1")
    expect(guard.isStopped("test-session-bounded")).toBe(true)
  })

  test("should clear stopped state on new user message (chat.message)", async () => {
    // given - a stopped session
    seedMission(["test-session-4"])
    const guard = createStopContinuationGuardHook(createMockMatrixxContext())
    const sessionID = "test-session-4"
    await guard.stop(sessionID)
    expect(guard.isStopped(sessionID)).toBe(true)

    // when - user sends a new message
    await guard["chat.message"]({ sessionID })

    // then - stop state should be cleared (one-time only)
    expect(readMissionState(directory)?.stop_requested).toBe(false)
    expect(guard.isStopped(sessionID)).toBe(false)
  })

  test("should not affect non-stopped sessions on chat.message", async () => {
    // given - a session that was never stopped
    seedMission(["test-session-5"])
    const guard = createStopContinuationGuardHook(createMockMatrixxContext())
    const sessionID = "test-session-5"

    // when - user sends a message (mission was never stopped)
    await guard["chat.message"]({ sessionID })

    // then - should not throw and session remains not stopped
    expect(guard.isStopped(sessionID)).toBe(false)
  })

  test("should handle undefined sessionID in chat.message", async () => {
    // given - a guard with a stopped mission
    seedMission(["some-session"])
    const guard = createStopContinuationGuardHook(createMockMatrixxContext())
    await guard.stop("some-session")

    // when - chat.message is called without sessionID
    await guard["chat.message"]({ sessionID: undefined })

    // then - should not throw and stop state remains
    expect(readMissionState(directory)?.stop_requested).toBe(true)
    expect(guard.isStopped("some-session")).toBe(true)
  })
})
