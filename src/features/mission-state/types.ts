/**
 * Mission State Types
 *
 * Manages the active work plan state for Morpheus orchestrator.
 * Named after the Matrix mission - the eternal task that must be rolled.
 */

import type { ProcessModeId, ProcessStage } from "../process-contract"

/** Minimal verification summary; absent until verification is recorded */
export interface MissionVerification {
  /** Whether verification passed */
  verified?: boolean
  /** ISO timestamp of the last verification check */
  checkedAt?: string
}

/** Matrix-loop runtime metadata persisted on the mission (mode "matrix-loop"). */
export interface MissionLoopRuntime {
  max_iterations: number
  completion_promise: string
  started_at: string
  prompt: string
  session_id?: string
  redpill?: boolean
  verification_failed_count?: number
  pending_feedback?: string
}
export interface MissionState {
  /** Absolute path to the active plan file */
  active_plan: string
  /** ISO timestamp when work started */
  started_at: string
  /** Session IDs that have worked on this plan */
  session_ids: string[]
  /** Plan name derived from filename */
  plan_name: string
  /** Agent type to use when resuming (e.g., 'niobe') */
  agent?: string
  /** Stable mission identifier derived from plan_name */
  mission_id: string
  /** Active process mode id (defaults to 'full') */
  mode: ProcessModeId
  /** Current stage in the process ladder (defaults to 'intake') */
  stage: ProcessStage
  /** Number of loop iterations executed (defaults to 0) */
  loop_counter: number
  /** Whether a stop has been requested (defaults to false) */
  stop_requested: boolean
  /** Optional verification summary; absent by default */
  verification?: MissionVerification
  /** Matrix-loop runtime metadata; present only for mode "matrix-loop" */
  loop_runtime?: MissionLoopRuntime
  /** ISO timestamp of the last state mutation */
  updated_at: string
}

export interface PlanProgress {
  /** Total number of checkboxes */
  total: number
  /** Number of completed checkboxes */
  completed: number
  /** Whether all numbered tasks are done (never true when total is 0) */
  isComplete: boolean
  /**
   * True when total is 0 (empty, prose-only, or missing plan).
   * isComplete is false for these plans (RUL-3); callers should log/warn and
   * route them to human triage instead of treating them as done.
   */
  needsTriage?: boolean
}

/**
 * Plan Persistence Types
 * Machine-parseable metadata appended as HTML comment to plan files
 */

/** Machine-parseable metadata appended as HTML comment to plan files */
export interface PlanMeta {
  /** Plan file name without .md extension */
  id: string
  /** ISO timestamp of last write */
  updatedAt: string
  /** Session ID that triggered the last write */
  sessionId: string
  /** Total todo count at time of write */
  todoTotal: number
  /** Completed todo count at time of write */
  todoCompleted: number
  /** Git HEAD at time of write (optional) */
  gitHead?: { sha: string; branch?: string }
  /** Rolled-up actual effort across linked tasks */
  effortActual?: { total: number; tokenUsd: number; taskCount: number; computedAt: string }
  /** Actual effort attributed per TODO checkbox text */
  perTodoActual?: Record<string, { total: number; tokenUsd: number; taskIds: string[] }>
  /** Planning-time estimate for the plan */
  estimate?: { perTodo?: Record<string, number>; total?: number; method?: string; updatedAt?: string }
  /** Estimate-vs-actual variance */
  variance?: { delta: number | null; pct: number | null; computedAt: string }
}

/** Events the plan-persister hook listens to */
export type PlanPersistEvent =
  | { type: "session.idle"; sessionID: string }
  | { type: "session.compacted"; sessionID: string }

/** Return value of buildRehydrationContext */
export interface RehydrationContext {
  planName: string
  planPath: string
  content: string
  progress: { total: number; completed: number }
  directive: string
}

/** Options for the plan-persister hook */
export interface PlanPersistenceOptions {
  /** Project root directory */
  directory: string
}
