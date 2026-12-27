/**
 * Mission State Machine
 *
 * Pure helpers over MissionState — no disk IO, always returns new objects.
 */

import { basename } from "node:path"
import {
  PROCESS_MODE_IDS,
  PROCESS_STAGES,
  type ProcessModeId,
  type ProcessStage,
} from "../process-contract"
import type { MissionState, MissionVerification } from "./types"

export const DEFAULT_MISSION_MODE: ProcessModeId = "full"
export const DEFAULT_MISSION_STAGE: ProcessStage = "intake"
export const DEFAULT_LOOP_COUNTER = 0
export const DEFAULT_STOP_REQUESTED = false

/** Derive a stable mission id from a plan name. */
export function deriveMissionId(planName: string): string {
  const safeName = planName.length > 0 ? planName : "unknown"
  return `mission-${safeName}`
}

export interface CreateMissionStateOptions {
  /** Agent type to use when resuming */
  agent?: string
  /** Process mode id override (defaults to "full") */
  mode?: ProcessModeId
  /** Initial stage override (defaults to "intake") */
  stage?: ProcessStage
  /** Mission id override (defaults to mission-<plan_name>) */
  missionId?: string
  /** Optional verification summary; absent by default */
  verification?: MissionVerification
  /** Clock injection for deterministic tests */
  now?: Date | string
}

function resolveTimestamp(now?: Date | string): string {
  if (now instanceof Date) {
    return now.toISOString()
  }
  if (typeof now === "string") {
    return now
  }
  return new Date().toISOString()
}

function isProcessModeId(value: unknown): value is ProcessModeId {
  return PROCESS_MODE_IDS.some((id) => id === value)
}

function isProcessStage(value: unknown): value is ProcessStage {
  return PROCESS_STAGES.some((stage) => stage === value)
}

/** Validate a raw mode value, falling back to the default mode. */
export function resolveMissionMode(value: unknown): ProcessModeId {
  return isProcessModeId(value) ? value : DEFAULT_MISSION_MODE
}

/** Validate a raw stage value, falling back to the default stage. */
export function resolveMissionStage(value: unknown): ProcessStage {
  return isProcessStage(value) ? value : DEFAULT_MISSION_STAGE
}

function nextStageFrom(stage: ProcessStage): ProcessStage {
  const index = PROCESS_STAGES.indexOf(stage)
  return index >= 0 && index < PROCESS_STAGES.length - 1 ? PROCESS_STAGES[index + 1] : stage
}

/**
 * Create a new mission state for a plan.
 * All process defaults are filled and `mission_id` is deterministic.
 * Accepts either an options object or the legacy `agent` string shorthand.
 */
export function createMissionState(
  planPath: string,
  sessionId: string,
  opts?: CreateMissionStateOptions | string
): MissionState {
  const options: CreateMissionStateOptions =
    typeof opts === "string" ? { agent: opts } : (opts ?? {})
  const timestamp = resolveTimestamp(options.now)
  const planName = basename(planPath, ".md")
  const state: MissionState = {
    active_plan: planPath,
    started_at: timestamp,
    session_ids: [sessionId],
    plan_name: planName,
    mission_id: options.missionId ?? deriveMissionId(planName),
    mode: options.mode ?? DEFAULT_MISSION_MODE,
    stage: options.stage ?? DEFAULT_MISSION_STAGE,
    loop_counter: DEFAULT_LOOP_COUNTER,
    stop_requested: DEFAULT_STOP_REQUESTED,
    updated_at: timestamp,
  }
  if (options.agent !== undefined) {
    state.agent = options.agent
  }
  if (options.verification !== undefined) {
    state.verification = options.verification
  }
  return state
}

/** Advance to the next stage in PROCESS_STAGES order, or to an explicit target. */
export function advanceMissionStage(state: MissionState, nextStage?: ProcessStage): MissionState {
  return { ...state, stage: nextStage ?? nextStageFrom(state.stage) }
}

/** Return a copy with stop_requested set to true. */
export function requestMissionStop(state: MissionState): MissionState {
  return { ...state, stop_requested: true }
}

/** Return a copy with stop_requested cleared. */
export function clearMissionStop(state: MissionState): MissionState {
  return { ...state, stop_requested: false }
}

/** A mission continues only while the plan is incomplete and no stop was requested. */
export function shouldContinueMission(state: MissionState, planComplete: boolean): boolean {
  return !(planComplete === true || state.stop_requested === true)
}

/** Return a copy with an incremented loop counter. */
export function incrementLoop(state: MissionState): MissionState {
  return { ...state, loop_counter: state.loop_counter + 1 }
}

/** Return a copy with a fresh updated_at timestamp. */
export function touchMission(state: MissionState, now?: Date | string): MissionState {
  return { ...state, updated_at: resolveTimestamp(now) }
}
