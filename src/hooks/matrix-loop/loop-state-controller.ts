import { log } from "../../shared/runtime/logger"
import {
	DEFAULT_COMPLETION_PROMISE,
	DEFAULT_MAX_ITERATIONS,
	HOOK_NAME,
} from "./constants"
import {
	clearState,
	incrementIterationSync,
	readState,
	stopState,
	writeState,
} from "./storage"
import type { MatrixLoopOptions, MatrixLoopState } from "./types"

export function createLoopStateController(options: {
	directory: string
	config: MatrixLoopOptions["config"] | undefined
}) {
	const { directory, config } = options

	return {
		startLoop(
			sessionID: string,
			prompt: string,
			loopOptions?: {
				maxIterations?: number
				completionPromise?: string
				redpill?: boolean
			},
		): boolean {
			const state: MatrixLoopState = {
				active: true,
				iteration: 1,
				max_iterations:
					loopOptions?.maxIterations ??
					config?.default_max_iterations ??
					DEFAULT_MAX_ITERATIONS,
				completion_promise:
					loopOptions?.completionPromise ?? DEFAULT_COMPLETION_PROMISE,
				...(loopOptions?.redpill !== undefined ? { redpill: loopOptions.redpill } : {}),
				started_at: new Date().toISOString(),
				prompt,
				session_id: sessionID,
			}

			const success = writeState(directory, state)
			if (success) {
				log(`[${HOOK_NAME}] Loop started`, {
					sessionID,
					maxIterations: state.max_iterations,
					completionPromise: state.completion_promise,
				})
			}
			return success
		},

		cancelLoop(sessionID: string): boolean {
			const state = readState(directory)
			if (!state || state.session_id !== sessionID) {
				return false
			}
			const success = stopState(directory)
			if (success) {
				log(`[${HOOK_NAME}] Loop cancelled`, { sessionID, iteration: state.iteration })
			}
			return success
		},

		getState(_sessionID?: string): MatrixLoopState | null {
			return readState(directory)
		},

		clear(_sessionID?: string): boolean {
			return clearState(directory)
		},

		incrementIteration(_sessionID?: string): MatrixLoopState | null {
			return incrementIterationSync(directory)
		},
	}
}
