/**
 * Process Contract Constants
 *
 * The single stage ladder, gate list, and process mode id union shared by
 * prompts, config, and tooling.
 */

/** Ordered stages of the software process ladder. */
export const PROCESS_STAGES = [
  "intake",
  "plan",
  "execute",
  "verify",
  "review",
  "secure",
  "ship",
] as const

/** Canonical stage union derived from {@link PROCESS_STAGES}. */
export type ProcessStage = (typeof PROCESS_STAGES)[number]

/** Gate ids enforced across the ladder. */
export const GATE_IDS = [
  "seraph",
  "smith",
  "plan-contract",
  "tdd",
  "definition-of-done",
  "review-panel",
  "security",
  "worktree-ship",
] as const

/** Canonical gate id union derived from {@link GATE_IDS}. */
export type GateId = (typeof GATE_IDS)[number]

/** Ids of every supported process mode. */
export const PROCESS_MODE_IDS = [
  "full",
  "small-change",
  "bug-fix",
  "bug-hunt",
  "refactor",
  "bdd",
  "security-audit",
  "quality-audit",
  "research",
  "redpill",
  "matrix-loop",
] as const

/** Canonical process mode id union derived from {@link PROCESS_MODE_IDS}. */
export type ProcessModeId = (typeof PROCESS_MODE_IDS)[number]
