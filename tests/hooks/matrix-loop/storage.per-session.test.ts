/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { readMissionState, requestMissionStop, writeMissionState } from "../../../src/features/mission-state"
import { createMatrixLoopHook } from "../../../src/hooks/matrix-loop/matrix-loop-hook"
import {
	_resetMatrixLoopRuntimeForTesting,
	clearState,
	incrementIteration,
	incrementIterationSync,
	readState,
	stopState,
	writeState,
} from "../../../src/hooks/matrix-loop/storage"
import type { MatrixLoopState } from "../../../src/hooks/matrix-loop/types"

function makeState(overrides: Partial<MatrixLoopState>): MatrixLoopState {
	return {
		active: true,
		iteration: 1,
		max_iterations: 10,
		completion_promise: "DONE",
		started_at: "2026-01-01T00:00:00.000Z",
		prompt: "default prompt",
		...overrides,
	}
}

function createMockContext(directory: string) {
	return {
		session: {
			prompt: async () => ({}),
			context: async () => [],
		},
		directory,
	} as unknown as Parameters<typeof createMatrixLoopHook>[0]
}

describe("matrix-loop storage on mission state", () => {
	let testDir: string

	beforeEach(() => {
		testDir = join(tmpdir(), `matrix-loop-mission-${Date.now()}-${Math.random().toString(36).slice(2)}`)
		mkdirSync(testDir, { recursive: true })
	})

	afterEach(() => {
		clearState(testDir)
		rmSync(testDir, { recursive: true, force: true })
	})

	test("startLoop stores loop_counter and stop_requested in mission.json with no private loop files", () => {
		//#given one hook starting a loop
		const hook = createMatrixLoopHook(createMockContext(testDir))
		const started = hook.startLoop("ses_alpha", "Build alpha")

		//#then mission state is the authority and no private loop store is created
		expect(started).toBe(true)
		const mission = readMissionState(testDir)
		expect(mission?.mode).toBe("matrix-loop")
		expect(mission?.loop_counter).toBe(1)
		expect(mission?.stop_requested).toBe(false)
		expect(existsSync(join(testDir, ".matrixx", "matrix-loop"))).toBe(false)
		expect(existsSync(join(testDir, ".matrixx", "matrix-loop.local.md"))).toBe(false)
	})

	test("a second session replaces the single mission loop slot", () => {
		//#given one hook on a project directory and two sessions starting a loop
		const hook = createMatrixLoopHook(createMockContext(testDir))
		const startedAlpha = hook.startLoop("ses_alpha", "Build alpha")
		const startedBeta = hook.startLoop("ses_beta", "Build beta")

		//#then the single mission loop slot reflects the latest session
		expect(startedAlpha).toBe(true)
		expect(startedBeta).toBe(true)
		expect(readState(testDir)?.prompt).toBe("Build beta")
		expect(readState(testDir)?.session_id).toBe("ses_beta")
		expect(readMissionState(testDir)?.loop_counter).toBe(1)
	})

	test("keeps runtime loop metadata while mission owns iteration and stop flags", () => {
		//#given a loop state written through storage
		const state = makeState({
			iteration: 3,
			prompt: "prompt for A",
			session_id: "ses_session_a",
			redpill: true,
			verification_failed_count: 2,
		})

		//#when written and read back
		expect(writeState(testDir, state)).toBe(true)
		const read = readState(testDir)

		//#then runtime metadata survives and iteration comes from mission.loop_counter
		expect(read?.iteration).toBe(3)
		expect(read?.prompt).toBe("prompt for A")
		expect(read?.session_id).toBe("ses_session_a")
		expect(read?.redpill).toBe(true)
		expect(read?.verification_failed_count).toBe(2)
		expect(readMissionState(testDir)?.loop_counter).toBe(3)
	})

	test("serializes 50 concurrent increments without losing an update", async () => {
		//#given one active loop in mission state
		const sessionID = "ses_concurrent"
		expect(writeState(testDir, makeState({ iteration: 1, session_id: sessionID }))).toBe(true)

		//#when 50 increments run concurrently against the same mission
		const results = await Promise.all(
			Array.from({ length: 50 }, () => incrementIteration(testDir)),
		)

		//#then every increment is accounted for exactly once
		const finalState = readState(testDir)
		expect(results.filter((state) => state !== null).length).toBe(50)
		expect(finalState?.iteration).toBe(51)
		expect(readMissionState(testDir)?.loop_counter).toBe(51)
	})

	test("sync increment advances mission loop_counter and returns null when stopped", () => {
		//#given an active loop
		expect(writeState(testDir, makeState({ iteration: 1, session_id: "ses_sync" }))).toBe(true)

		//#when incremented synchronously
		const next = incrementIterationSync(testDir)

		//#then mission loop_counter advances
		expect(next?.iteration).toBe(2)
		expect(readMissionState(testDir)?.loop_counter).toBe(2)

		//#when stop is requested
		expect(stopState(testDir)).toBe(true)
		expect(readMissionState(testDir)?.stop_requested).toBe(true)

		//#then further increments and reads are refused
		expect(incrementIterationSync(testDir)).toBeNull()
		expect(readState(testDir)).toBeNull()
	})

	test("clearState removes the loop authority and returns to no active loop", () => {
		//#given an active loop
		expect(writeState(testDir, makeState({ session_id: "ses_clear" }))).toBe(true)

		//#when clearing loop state
		expect(clearState(testDir)).toBe(true)

		//#then no loop state remains
		expect(readState(testDir)).toBeNull()
		expect(readMissionState(testDir)).toBeNull()
	})

	test("stop_requested written directly to mission state blocks read and increment", () => {
		//#given an active loop mission
		expect(writeState(testDir, makeState({ iteration: 2, session_id: "ses_stop" }))).toBe(true)
		const mission = readMissionState(testDir)
		expect(mission).not.toBeNull()

		//#when stop_requested is persisted via the mission-state helper
		writeMissionState(testDir, requestMissionStop(mission!))

		//#then the loop is stopped without a private stop store
		expect(readState(testDir)).toBeNull()
		expect(incrementIterationSync(testDir)).toBeNull()
		expect(readMissionState(testDir)?.stop_requested).toBe(true)
	})
	test("loop runtime survives a restart through mission state", () => {
		//#given an active loop with runtime metadata written to mission state
		expect(
			writeState(
				testDir,
				makeState({
					iteration: 2,
					prompt: "restart prompt",
					session_id: "ses_restart",
					max_iterations: 7,
					redpill: true,
				}),
			),
		).toBe(true)
		//#when the in-memory runtime cache is dropped (process restart)
		_resetMatrixLoopRuntimeForTesting()
		//#then the loop rehydrates from mission.json and keeps advancing
		const rehydrated = readState(testDir)
		expect(rehydrated?.prompt).toBe("restart prompt")
		expect(rehydrated?.session_id).toBe("ses_restart")
		expect(rehydrated?.max_iterations).toBe(7)
		expect(rehydrated?.redpill).toBe(true)
		expect(rehydrated?.iteration).toBe(2)
		const next = incrementIterationSync(testDir)
		expect(next?.iteration).toBe(3)
		expect(readMissionState(testDir)?.loop_counter).toBe(3)
	})
})
