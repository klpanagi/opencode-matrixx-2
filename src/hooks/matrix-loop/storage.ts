import {
	clearMissionState,
	clearMissionStop,
	createMissionState,
	incrementLoop,
	type MissionLoopRuntime,
	type MissionState,
	readMissionState,
	requestMissionStop,
	shouldContinueMission,
	touchMission,
	updateMissionState,
	writeMissionState,
} from "../../features/mission-state"
import { log } from "../../shared/runtime/logger"
import { HOOK_NAME } from "./constants"
import type { MatrixLoopState } from "./types"

interface LoopRuntime {
	max_iterations: number
	completion_promise: string
	started_at: string
	prompt: string
	session_id?: string
	redpill?: boolean
	verification_failed_count?: number
	pending_feedback?: string
}

function toMissionLoopRuntime(runtime: LoopRuntime): MissionLoopRuntime {
	return {
		max_iterations: runtime.max_iterations,
		completion_promise: runtime.completion_promise,
		started_at: runtime.started_at,
		prompt: runtime.prompt,
		...(runtime.session_id !== undefined ? { session_id: runtime.session_id } : {}),
		...(runtime.redpill !== undefined ? { redpill: runtime.redpill } : {}),
		...(runtime.verification_failed_count !== undefined
			? { verification_failed_count: runtime.verification_failed_count }
			: {}),
		...(runtime.pending_feedback !== undefined
			? { pending_feedback: runtime.pending_feedback }
			: {}),
	}
}
function readRuntimeFromMission(mission: MissionState): LoopRuntime | null {
	const raw: unknown = mission.loop_runtime
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return null
	}
	const candidate = raw as Record<string, unknown>
	if (
		typeof candidate.max_iterations !== "number" ||
		typeof candidate.completion_promise !== "string" ||
		typeof candidate.started_at !== "string" ||
		typeof candidate.prompt !== "string"
	) {
		return null
	}
	return {
		max_iterations: candidate.max_iterations,
		completion_promise: candidate.completion_promise,
		started_at: candidate.started_at,
		prompt: candidate.prompt,
		...(typeof candidate.session_id === "string" ? { session_id: candidate.session_id } : {}),
		...(typeof candidate.redpill === "boolean" ? { redpill: candidate.redpill } : {}),
		...(typeof candidate.verification_failed_count === "number"
			? { verification_failed_count: candidate.verification_failed_count }
			: {}),
		...(typeof candidate.pending_feedback === "string"
			? { pending_feedback: candidate.pending_feedback }
			: {}),
	}
}
const runtimeByDirectory = new Map<string, LoopRuntime>()
const stateOperationChains = new Map<string, Promise<unknown>>()
/** Test hook: drop the in-memory runtime cache to simulate a process restart. */
export function _resetMatrixLoopRuntimeForTesting(): void {
	runtimeByDirectory.clear()
}

function toLoopState(mission: MissionState, runtime: LoopRuntime): MatrixLoopState {
	return {
		active: true,
		iteration: mission.loop_counter,
		max_iterations: runtime.max_iterations,
		completion_promise: runtime.completion_promise,
		started_at: runtime.started_at,
		prompt: runtime.prompt,
		...(runtime.session_id !== undefined ? { session_id: runtime.session_id } : {}),
		...(runtime.redpill !== undefined ? { redpill: runtime.redpill } : {}),
		...(runtime.verification_failed_count !== undefined
			? { verification_failed_count: runtime.verification_failed_count }
			: {}),
		...(runtime.pending_feedback !== undefined
			? { pending_feedback: runtime.pending_feedback }
			: {}),
	}
}

function toRuntime(state: MatrixLoopState): LoopRuntime {
	return {
		max_iterations: state.max_iterations,
		completion_promise: state.completion_promise,
		started_at: state.started_at,
		prompt: state.prompt,
		...(state.session_id !== undefined ? { session_id: state.session_id } : {}),
		...(state.redpill !== undefined ? { redpill: state.redpill } : {}),
		...(state.verification_failed_count !== undefined
			? { verification_failed_count: state.verification_failed_count }
			: {}),
		...(state.pending_feedback !== undefined
			? { pending_feedback: state.pending_feedback }
			: {}),
	}
}

function buildMission(directory: string, state: MatrixLoopState): MissionState {
	const existing = readMissionState(directory)
	const base =
		existing ??
		createMissionState("", state.session_id ?? "", {
			mode: "matrix-loop",
			now: state.started_at,
		})
	const sessionIds =
		state.session_id !== undefined && !base.session_ids.includes(state.session_id)
			? [...base.session_ids, state.session_id]
			: base.session_ids
	const withLoop: MissionState = {
		...base,
		mode: "matrix-loop",
		loop_counter: state.iteration,
		session_ids: sessionIds,
		loop_runtime: toMissionLoopRuntime(state),
	}
	const withStop = state.active ? clearMissionStop(withLoop) : requestMissionStop(withLoop)
	return touchMission(withStop)
}

export function readState(directory: string): MatrixLoopState | null {
	const mission = readMissionState(directory)
	if (!mission) {
		return null
	}
	if (mission.mode !== "matrix-loop") {
		return null
	}
	if (!shouldContinueMission(mission, false)) {
		return null
	}
	const runtime = runtimeByDirectory.get(directory) ?? readRuntimeFromMission(mission)
	if (!runtime) {
		return null
	}
	runtimeByDirectory.set(directory, runtime)
	return toLoopState(mission, runtime)
}

export function writeState(directory: string, state: MatrixLoopState): boolean {
	const mission = buildMission(directory, state)
	if (!writeMissionState(directory, mission)) {
		log(`[${HOOK_NAME}] Failed to write loop state to mission`, { directory })
		return false
	}
	runtimeByDirectory.set(directory, toRuntime(state))
	return true
}

export function clearState(directory: string): boolean {
	runtimeByDirectory.delete(directory)
	const mission = readMissionState(directory)
	if (mission?.mode === "matrix-loop") {
		return clearMissionState(directory)
	}
	return true
}

export function stopState(directory: string): boolean {
	runtimeByDirectory.delete(directory)
	const mission = readMissionState(directory)
	if (!mission) {
		return true
	}
	return updateMissionState(directory, requestMissionStop) !== null
}

export function clearLoopFeedback(directory: string): void {
	const runtime = runtimeByDirectory.get(directory)
	if (!runtime) {
		return
	}
	delete runtime.pending_feedback
	const mission = readMissionState(directory)
	if (mission?.mode === "matrix-loop") {
		writeMissionState(directory, {
			...mission,
			loop_runtime: toMissionLoopRuntime(runtime),
		})
	}
}

function incrementState(directory: string): MatrixLoopState | null {
	const mission = readMissionState(directory)
	if (!mission) {
		return null
	}
	if (mission.mode !== "matrix-loop" || !shouldContinueMission(mission, false)) {
		return null
	}
	const runtime = runtimeByDirectory.get(directory)
	if (!runtime) {
		return null
	}
	const nextMission = touchMission(incrementLoop(mission))
	if (!writeMissionState(directory, nextMission)) {
		log(`[${HOOK_NAME}] Failed to persist loop counter`, {
			directory,
			loopCounter: nextMission.loop_counter,
		})
		return null
	}
	return toLoopState(nextMission, runtime)
}

function enqueueStateOperation<T>(
	directory: string,
	operation: () => Promise<T> | T,
): Promise<T> {
	const previous = stateOperationChains.get(directory) ?? Promise.resolve()
	const next = previous.then(operation, operation)
	stateOperationChains.set(directory, next)
	const releaseChain = () => {
		if (stateOperationChains.get(directory) === next) {
			stateOperationChains.delete(directory)
		}
	}
	next.then(releaseChain, releaseChain)
	return next
}

export function incrementIteration(directory: string): Promise<MatrixLoopState | null> {
	return enqueueStateOperation(directory, () => incrementState(directory))
}

export function incrementIterationSync(directory: string): MatrixLoopState | null {
	return incrementState(directory)
}
