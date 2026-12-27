/**
 * Task 4 — the admission gate, as a PURE function over two gathered facts.
 *
 * LOCKED decision #2 applies to this file most sharply: the gate has NO
 * consumer in code. It is rendered because the DoD mandates it, and it must
 * therefore never become a control-flow branch. `deriveGateState` returns data;
 * nothing branches on it, nothing exits non-zero, nothing blocks.
 *
 * The two independent signals are `progress.isComplete` (the plan's own
 * checkboxes) and `admission.corroborationCount` (task-store terminal records
 * plus machine-written notepad completion stamps). `corroborationCount >= 2`
 * means they were corroborated by both.
 *
 * The two failure modes are kept APART on purpose:
 *
 * - `disagree` — one signal says the work is finished and the other does not.
 *   That is a finding about the plan, and it is rendered by name.
 * - `unavailable` — corroboration is STRUCTURALLY absent (0 or 1 of 2 signals),
 *   so there is nothing to disagree with. A zero-task plan reports
 *   `isComplete: false` with `needsTriage: true`, so it can never be mistaken
 *   for a corroborated completion.
 *
 * Collapsing them would be a lie: "unavailable" is not "the signals conflict",
 * it is "the signals were never there".
 */
import { isPlanComplete } from "../mission-state/completion"
import type { AdmissionFacts, ProgressFacts } from "./gather-types"
import type { GateEvidence, GateState, ReviewGate } from "./report-types"

const CORROBORATION_REQUIRED = 2

export function deriveGateState(
  progress: ProgressFacts,
  admission: AdmissionFacts,
): ReviewGate {
  const count = admission.corroborationCount
  const evidence: GateEvidence = count >= CORROBORATION_REQUIRED ? "corroborated" : "unavailable"
  const state = decide(progress, admission)
  return {
    state,
    evidence,
    corroborationCount: count,
    detail: detailFor(state, progressComplete(progress), count),
  }
}

/**
 * The independent signal is PRESENT when at least one of the two artefacts
 * exists. Mirrors `signalsPresent` in `admission-gate.ts`: presence is
 * checked BEFORE the conflict case, because "the signals were never there"
 * and "the signals conflict" are different statements.
 */
function signalsPresent(admission: AdmissionFacts): boolean {
  return admission.linkedTerminalTasks.length > 0 || admission.notepadCompletionStamps.length > 0
}

/** Progress facts carry no front-matter status; reduce the canonical gate to checkbox completeness. */
function progressComplete(progress: ProgressFacts): boolean {
  return isPlanComplete({
    total: progress.total,
    completed: progress.completed,
    status: "completed",
  })
}

function decide(progress: ProgressFacts, admission: AdmissionFacts): GateState {
  const count = admission.corroborationCount
  if (!signalsPresent(admission)) return "unavailable"
  const complete = progressComplete(progress)
  if (complete !== count >= CORROBORATION_REQUIRED) return "disagree"
  if (complete) return "agree"
  return count >= CORROBORATION_REQUIRED ? "disagree" : "unavailable"
}

function detailFor(state: GateState, complete: boolean, count: number): string {
  if (state === "agree") {
    return `The plan reports complete and ${count} of ${CORROBORATION_REQUIRED} independent signals corroborate it.`
  }
  if (state === "disagree") {
    return `The plan reports isComplete=${String(complete)} but only ${count} of ${CORROBORATION_REQUIRED} independent signals corroborate it. The two signals disagree; neither is treated as ground truth.`
  }
  return `gateEvidence: "unavailable" — ${count} of ${CORROBORATION_REQUIRED} independent signals are present, so corroboration is structurally absent and there is nothing to disagree with.`
}

/** The zero-task case T2 calls out: a plan with no tasks always needs triage. */
export function needsTriageNote(progress: ProgressFacts): string {
  if (progress.needsTriage !== true) return ""
  return " The plan needs triage: it declares zero tasks, so no signal can corroborate its completion."
}
