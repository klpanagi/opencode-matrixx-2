/**
 * Process Contract Registry
 *
 * MODE_REGISTRY is the sole declaration of process modes. Every workflow
 * resolves to one of these modes on the shared seven-stage ladder.
 */
import type { BuiltinCommandName } from "../builtin-commands"
import { PROCESS_STAGES, type ProcessModeId, type ProcessStage } from "./constants"
import type { GateOverride, ProcessMode } from "./types"

/**
 * Return the requested stages in canonical PROCESS_STAGES order, removing
 * duplicates and stages that are not part of the ladder.
 */
export function orderedSubset(stages: readonly ProcessStage[]): ProcessStage[] {
  const requested = new Set<ProcessStage>(stages)
  return PROCESS_STAGES.filter((stage) => requested.has(stage))
}

const PLAN_REVIEW_SECURITY_SKIPS: readonly GateOverride[] = [
  { gate: "seraph", action: "skip" },
  { gate: "smith", action: "skip" },
  { gate: "plan-contract", action: "skip" },
  { gate: "review-panel", action: "skip" },
  { gate: "security", action: "skip" },
]

const SECURITY_SKIP_UNLESS_SECURITY_RELATED: readonly GateOverride[] = [
  { gate: "security", action: "skip-unless", unless: "security-related" },
]

export const MODE_REGISTRY = {
  full: {
    id: "full",
    stages: PROCESS_STAGES,
    gateOverrides: [],
    entryArtifact: "request",
    exitArtifact: "PR to dev + verdict + evidence",
  },
  "small-change": {
    id: "small-change",
    stages: orderedSubset(["intake", "execute", "verify", "ship"]),
    gateOverrides: PLAN_REVIEW_SECURITY_SKIPS,
    entryArtifact: "request",
    exitArtifact: "PR to dev",
  },
  "bug-fix": {
    id: "bug-fix",
    stages: orderedSubset(["intake", "plan", "execute", "verify", "review", "ship"]),
    gateOverrides: SECURITY_SKIP_UNLESS_SECURITY_RELATED,
    entryArtifact: "bug report/reproducer",
    exitArtifact: "PR to dev",
  },
  "bug-hunt": {
    id: "bug-hunt",
    stages: orderedSubset(["intake", "plan", "execute", "verify", "review", "ship"]),
    gateOverrides: SECURITY_SKIP_UNLESS_SECURITY_RELATED,
    entryArtifact: "hunt scope",
    exitArtifact: "findings report",
  },
  refactor: {
    id: "refactor",
    stages: orderedSubset(["intake", "plan", "execute", "verify", "review", "ship"]),
    gateOverrides: SECURITY_SKIP_UNLESS_SECURITY_RELATED,
    entryArtifact: "refactor target",
    exitArtifact: "PR to dev",
  },
  bdd: {
    id: "bdd",
    stages: orderedSubset(["intake", "plan", "execute", "verify", "review", "ship"]),
    gateOverrides: SECURITY_SKIP_UNLESS_SECURITY_RELATED,
    entryArtifact: "BDD contract",
    exitArtifact: "PR to dev",
  },
  "security-audit": {
    id: "security-audit",
    stages: orderedSubset(["intake", "plan", "execute", "verify", "secure", "ship"]),
    gateOverrides: [{ gate: "review-panel", action: "advisory" }],
    entryArtifact: "audit scope",
    exitArtifact: "sentinel report .matrixx/audits/<run-N>/",
  },
  "quality-audit": {
    id: "quality-audit",
    stages: orderedSubset(["intake", "verify", "ship"]),
    gateOverrides: PLAN_REVIEW_SECURITY_SKIPS,
    entryArtifact: "audit scope",
    exitArtifact: "advisory quality report",
  },
  research: {
    id: "research",
    stages: orderedSubset(["intake", "plan", "execute", "verify", "ship"]),
    gateOverrides: [
      { gate: "review-panel", action: "skip" },
      { gate: "security", action: "skip" },
    ],
    entryArtifact: "research question",
    exitArtifact: "research report",
  },
  redpill: {
    id: "redpill",
    stages: PROCESS_STAGES,
    gateOverrides: [],
    entryArtifact: "request",
    exitArtifact: "PR + overlay state",
  },
  "matrix-loop": {
    id: "matrix-loop",
    stages: PROCESS_STAGES,
    gateOverrides: [],
    entryArtifact: "plan",
    exitArtifact: "loop verdict + PR",
  },
} as const satisfies Record<ProcessModeId, ProcessMode>

/** Look up a process mode by id. */
export function getProcessMode(id: ProcessModeId): ProcessMode {
  return MODE_REGISTRY[id]
}

/** Builtin commands that initiate a process mode. */
export const COMMAND_MODE_MAP = {
  "start-work": "full",
  "matrix-loop": "matrix-loop",
  "rp-loop": "matrix-loop",
  refactor: "refactor",
  "bug-hunt": "bug-hunt",
  "bug-fix": "bug-fix",
  "bdd-pipeline": "bdd",
  "security-audit": "security-audit",
  "quality-audit": "quality-audit",
  research: "research",
  redpill: "redpill",
} as const satisfies Partial<Record<BuiltinCommandName, ProcessModeId>>
