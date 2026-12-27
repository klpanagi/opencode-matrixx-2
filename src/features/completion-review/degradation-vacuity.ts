/**
 * Task 6 — the plan-level `not_scorable` gate: the vacuous-completeness trap
 * and the unfinished-plan rule.
 *
 * Two plan-level causes, checked in a fixed order, and BOTH are terminal for the
 * whole review:
 *
 * 1. **Vacuous completeness** — `needsTriage` is set by
 *    `countPlanProgressFromContent` exactly when `total === 0`
 *    (`src/features/mission-state/storage.ts`). Zero-task plans are also
 *    `isComplete: false` (RUL-3), so a naive scorer cannot divide by zero; the
 *    specific `vacuous_completeness` cause is still reported because
 *    `needsTriage` is consulted BEFORE `isComplete`.
 * 2. **Execution incomplete** — `isComplete: false`. A post-execution reviewer
 *    that scored a still-running plan would emit a partial score, which reads
 *    as a verdict on work nobody finished. There is no partial score.
 */
import { type NotScorableCause, notScorableReason } from "./degradation-types"
import type { ProgressFacts } from "./gather-types"

/** Which plan-level rule fired, or `null` when the plan may be scored at all. */
export function planGateCause(progress: ProgressFacts): NotScorableCause | null {
  if (progress.needsTriage === true) return "vacuous_completeness"
  if (!progress.isComplete) return "execution_incomplete"
  return null
}

/** True when the plan must not be scored, for any plan-level reason. */
export function isPlanNotScorable(progress: ProgressFacts): boolean {
  return planGateCause(progress) !== null
}

/** The reason text a not_scorable plan carries, or `null` when scorable. */
export function planGateReason(progress: ProgressFacts): string | null {
  const cause = planGateCause(progress)
  return cause === null ? null : notScorableReason(cause)
}
