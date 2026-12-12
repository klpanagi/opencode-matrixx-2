/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createMatrixLoopHook } from "../../../src/hooks/matrix-loop/matrix-loop-hook"
import { MatrixLoopConfigSchema } from "../../../src/config/schema/matrix-loop"
import * as detectorModule from "../../../src/hooks/matrix-loop/completion-promise-detector"
import { clearState } from "../../../src/hooks/matrix-loop/storage"

describe("matrix-loop event handler", () => {
	const TEST_DIR = join(tmpdir(), `matrix-loop-event-handler-test-${Date.now()}`)
	let messagesCalls: Array<{ sessionID: string }>
	let mockSessionMessages: Array<{ info?: { role?: string }; parts?: Array<{ type: string; text?: string }> }>

	function createMockMatrixxContext() {
		messagesCalls = []
		return {
			session: {
				prompt: async () => ({}),
				context: async (opts: { sessionID: string }) => {
					messagesCalls.push({ sessionID: opts.sessionID })
					return mockSessionMessages
				},
				create: async () => ({ id: "verify-session-1" }),
				remove: async () => ({}),
			},
			directory: TEST_DIR,
		} as unknown as Parameters<typeof createMatrixLoopHook>[0]
	}

	beforeEach(() => {
		mockSessionMessages = []
		if (!existsSync(TEST_DIR)) {
			mkdirSync(TEST_DIR, { recursive: true })
		}
		clearState(TEST_DIR)
	})

	afterEach(() => {
		clearState(TEST_DIR)
		if (existsSync(TEST_DIR)) {
			rmSync(TEST_DIR, { recursive: true, force: true })
		}
	})

	//#given session.idle fires with a loop that has completion promise in messages
	//#and verification is enabled (triggers both detection AND verification paths)
	//#when event handler runs
	//#then session.messages is called exactly once (cached between detector and verifier)
	test("session.idle event calls session.messages at most once per handler", async () => {
		// given - mock with completion promise in assistant message (triggers detection)
		mockSessionMessages = [
			{ type: "assistant", content: [{ type: "text", text: "<promise>DONE</promise>" }] },
		]
		const hook = createMatrixLoopHook(createMockMatrixxContext(), {
			getTranscriptPath: () => join(TEST_DIR, "nonexistent.jsonl"),
			verification: { enabled: true, timeoutMs: 1000 },
		})
		hook.startLoop("session-123", "Build API", { redpill: true })

		// when - session.idle event triggers both detection AND verification
		await hook.event({
			 type: "session.idle", data: { sessionID: "session-123" } ,
		})

		// then - session.messages called exactly ONCE (H4: shared between detector + verifier)
		expect(messagesCalls.length).toBe(1)
		expect(messagesCalls[0].sessionID).toBe("session-123")
	})

	describe("completion tail bytes wiring", () => {
		const ENV_KEY = "MATRIXX_COMPLETION_TAIL_BYTES"
		let scanSpy: ReturnType<typeof spyOn>
		let originalEnv: string | undefined

		beforeEach(() => {
			originalEnv = process.env[ENV_KEY]
			delete process.env[ENV_KEY]
			scanSpy = spyOn(detectorModule, "scanTranscript").mockReturnValue({
				completed: true,
				mode: "tail",
				bytesRead: 1,
				jsonParses: 1,
			})
		})

		afterEach(() => {
			scanSpy.mockRestore()
			if (originalEnv === undefined) delete process.env[ENV_KEY]
			else process.env[ENV_KEY] = originalEnv
		})

		async function runIdle(options: Parameters<typeof createMatrixLoopHook>[1]): Promise<void> {
			const hook = createMatrixLoopHook(createMockMatrixxContext(), {
				getTranscriptPath: () => join(TEST_DIR, "transcript.jsonl"),
				...options,
			})
			expect(hook.startLoop("session-123", "Build API", { maxIterations: 1 })).toBe(true)
			await hook.event({ type: "session.idle", data: { sessionID: "session-123" } })
		}

		function receivedTailBytes(): unknown {
			expect(scanSpy).toHaveBeenCalled()
			const firstCall = scanSpy.mock.calls[0] as unknown[]
			return firstCall[2]
		}

		test("passes config completion_tail_bytes through the event handler", async () => {
			//#given a config that sets a 4 KB tail
			const config = MatrixLoopConfigSchema.parse({ completion_tail_bytes: 4096 })

			//#when session.idle runs the handler
			await runIdle({ config })

			//#then the detector receives the configured window
			expect(receivedTailBytes()).toBe(4096)
		})

		test("falls back to the default tail window without config or env", async () => {
			//#given no config override
			//#when session.idle runs the handler
			await runIdle({})

			//#then the detector receives the default window
			expect(receivedTailBytes()).toBe(65536)
		})

		test("lets MATRIXX_COMPLETION_TAIL_BYTES override the config", async () => {
			//#given the env override and a conflicting config value
			process.env[ENV_KEY] = "0"
			const config = MatrixLoopConfigSchema.parse({ completion_tail_bytes: 4096 })

			//#when session.idle runs the handler
			await runIdle({ config })

			//#then the env value wins
			expect(receivedTailBytes()).toBe(0)
		})
	})

	describe("transcript-first ordering", () => {
		test("skips the session message API when the transcript carries the promise", async () => {
			//#given a transcript whose last line carries the promise
			writeFileSync(
				join(TEST_DIR, "hit.jsonl"),
				`${JSON.stringify({ type: "assistant", content: [{ type: "text", text: "<promise>DONE</promise>" }] })}\n`,
				"utf-8",
			)
			const hook = createMatrixLoopHook(createMockMatrixxContext(), {
				getTranscriptPath: () => join(TEST_DIR, "hit.jsonl"),
			})
			hook.startLoop("session-123", "Build API", { maxIterations: 1 })

			//#when session.idle runs the handler
			await hook.event({ type: "session.idle", data: { sessionID: "session-123" } })

			//#then the API was never touched
			expect(messagesCalls.length).toBe(0)
		})

		test("calls the session message API once when the transcript misses", async () => {
			//#given a transcript without the promise and no promise in messages
			writeFileSync(
				join(TEST_DIR, "miss.jsonl"),
				`${JSON.stringify({ type: "assistant", content: [{ type: "text", text: "still working" }] })}\n`,
				"utf-8",
			)
			mockSessionMessages = []
			const hook = createMatrixLoopHook(createMockMatrixxContext(), {
				getTranscriptPath: () => join(TEST_DIR, "miss.jsonl"),
			})
			hook.startLoop("session-123", "Build API", { maxIterations: 1 })

			//#when session.idle runs the handler
			await hook.event({ type: "session.idle", data: { sessionID: "session-123" } })

			//#then the API fallback ran exactly once
			expect(messagesCalls.length).toBe(1)
		})
	})
})
