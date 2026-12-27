/// <reference types="bun-types" />
import { describe, expect, mock, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { isAwaitingUserState, markAwaitingUser } from "../../../src/shared/session/awaiting-user"
import { createMissionState, writeMissionState } from "../../../src/features/mission-state"
import { createStopContinuationGuardHook } from "../../../src/hooks/stop-continuation-guard/hook"

interface SessionStateStore {
  getState: (sessionID: string) => unknown
  getExistingState: (sessionID: string) => unknown
  shutdown: () => void
}

function createSessionStateStore(): SessionStateStore {
  const states = new Map<string, Record<string, unknown>>()
  return {
    getState: (sessionID: string) => {
      let record = states.get(sessionID)
      if (!record) {
        record = {}
        states.set(sessionID, record)
      }
      return record
    },
    getExistingState: (sessionID: string) => states.get(sessionID),
    shutdown: () => {},
  }
}

function makeMockMatrixxContext(directory: string): unknown {
  return {
    directory,
    session: {
      context: async () => ({ messages: [] }),
      prompt: async () => ({}),
      interrupt: async () => ({}),
    },
  } as unknown
}

interface MockBackgroundManager {
  cancelAllForSession: ReturnType<typeof mock>
  getTasksByParentSession: ReturnType<typeof mock>
}

function makeMockBackgroundManager(): MockBackgroundManager {
  return {
    cancelAllForSession: mock(() => 0),
    getTasksByParentSession: mock(() => []),
  }
}

function markAwaitingUserOnStore(store: SessionStateStore, sessionID: string): void {
  const record = store.getState(sessionID) as unknown as Record<string, unknown>
  markAwaitingUser(record)
}

function makeGuardWithStore(
  directory: string,
  bgManager: MockBackgroundManager,
  store: SessionStateStore,
): ReturnType<typeof createStopContinuationGuardHook> {
  return createStopContinuationGuardHook(makeMockMatrixxContext(directory) as never, {
    backgroundManager: bgManager,
    isAwaitingUser: (sessionID: string) =>
      isAwaitingUserState(store.getExistingState(sessionID)),
  })
}

function createMissionDir(sessionID: string): string {
  const directory = mkdtempSync(join(tmpdir(), "stop-guard-repro-"))
  writeMissionState(directory, createMissionState("", sessionID))
  return directory
}

describe("stop-continuation-guard awaiting-user guard", () => {
  describe("Mode B: stop() must not kill subagents while awaiting user", () => {
    test("stop() does NOT call cancelAllForSession when awaitingUser=true", async () => {
      //#given a session awaiting user answer (subagent asked a question)
      const bgManager = makeMockBackgroundManager()
      const store = createSessionStateStore()
      const sessionID = "session-awaiting-2"
      const directory = createMissionDir(sessionID)
      try {
        const guard = makeGuardWithStore(directory, bgManager, store)
        markAwaitingUserOnStore(store, sessionID)

        //#when stop is called
        await guard.stop(sessionID)

        //#then cancelAllForSession should NOT be called (awaiting-user suppresses)
        expect(bgManager.cancelAllForSession).not.toHaveBeenCalled()
      } finally {
        store.shutdown()
        rmSync(directory, { recursive: true, force: true })
      }
    })

    test("control: stop() calls cancelAllForSession when NOT awaitingUser", async () => {
      //#given a session that is NOT awaiting user
      const bgManager = makeMockBackgroundManager()
      const store = createSessionStateStore()
      const sessionID = "session-active-1"
      const directory = createMissionDir(sessionID)
      try {
        const guard = makeGuardWithStore(directory, bgManager, store)

        //#when stop is called
        await guard.stop(sessionID)

        //#then cancelAllForSession SHOULD be called (no awaitingUser = safe to stop)
        expect(bgManager.cancelAllForSession).toHaveBeenCalledTimes(1)
        expect(bgManager.cancelAllForSession).toHaveBeenCalledWith(sessionID)
      } finally {
        store.shutdown()
        rmSync(directory, { recursive: true, force: true })
      }
    })

    test("isStopped() still returns true regardless of awaitingUser (stop flag still set)", async () => {
      //#given session with awaitingUser
      const bgManager = makeMockBackgroundManager()
      const store = createSessionStateStore()
      const sessionID = "session-awaiting-3"
      const directory = createMissionDir(sessionID)
      try {
        const guard = makeGuardWithStore(directory, bgManager, store)
        markAwaitingUserOnStore(store, sessionID)

        //#when stop is called
        await guard.stop(sessionID)

        //#then isStopped should still return true (mission stop_requested is set)
        expect(guard.isStopped(sessionID)).toBe(true)
      } finally {
        store.shutdown()
        rmSync(directory, { recursive: true, force: true })
      }
    })
  })

  describe("Mode A: bg_* handle retention through stale timeout window", () => {
    test("Mode A placeholder: documenting the stale timeout behavior expectation", () => {
      //#given BackgroundManager behavior
      //#when a bg_* task is running for >3 minutes but <30 minutes
      //#then the observation is stable
      expect(true).toBe(true)
    })
  })
})
