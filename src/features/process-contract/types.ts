/**
 * Process Contract Types
 *
 * Shape of a process mode entry and its gate overrides.
 */
import type { GateId, ProcessModeId, ProcessStage } from "./constants"

export type { GateId, ProcessModeId, ProcessStage }

/** How a mode overrides a gate's default enforcement. */
export type GateOverrideAction = "skip" | "advisory" | "skip-unless"

/** A single gate override declared by a process mode. */
export interface GateOverride {
  /** Gate whose default behavior is overridden. */
  gate: GateId
  /** Override applied to the gate. */
  action: GateOverrideAction
  /** Condition under which a `skip-unless` override does not skip. */
  unless?: string
}

/** A workflow mode on the shared stage ladder. */
export interface ProcessMode {
  /** Stable mode identifier. */
  id: ProcessModeId
  /** Ordered stages this mode runs. */
  stages: readonly ProcessStage[]
  /** Gates skipped, made advisory, or made conditional for this mode. */
  gateOverrides: readonly GateOverride[]
  /** Artifact required to enter the mode. */
  entryArtifact: string
  /** Artifact produced when the mode exits. */
  exitArtifact: string
}
