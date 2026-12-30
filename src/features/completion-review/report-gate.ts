/**
 * The REPORT layer of the admission gate — a thin adapter over the single
 * canonical gate in `admission-gate.ts` (`evaluateAdmission`).
 *
 * There is EXACTLY ONE gate rule in this feature. `deriveGateState` never
 * re-decides anything: it delegates to `evaluateAdmission` over the same two
 * gathered facts and maps the canonical decision onto the `ReviewGate` shape
 * the report renderer and the `.json` sidecar consume. Duplicating the rule
 * here is how the sidecar once said `agree` while the gather payload said
 * `disagree` for the same plan (the legacy `corroborationCount >= 2` reading
 * versus the canonical "records account for the declared work" rule); this
 * module now contains no rule at all, so that drift is structurally impossible.
 *
 * Mapping, one field at a time, so the shapes cannot diverge:
 *   `state`              <- `decision.gateState`
 *   `evidence`           <- `decision.gateEvidence`
 *   `corroborationCount` <- `decision.corroborationCount`
 *   `detail`             <- `decision.reason`
 *
 * LOCKED decision #2 still applies: the gate returns data and nothing else.
 * Nothing branches on it, nothing exits non-zero, nothing blocks. The report
 * and the sidecar RENDER the canonical state; they never re-derive it.
 */
import { evaluateAdmission } from "./admission-gate"
import type { AdmissionFacts, ProgressFacts } from "./gather-types"
import type { ReviewGate } from "./report-types"

export function deriveGateState(progress: ProgressFacts, admission: AdmissionFacts): ReviewGate {
  const decision = evaluateAdmission({ progress, admission })
  return {
    state: decision.gateState,
    evidence: decision.gateEvidence,
    corroborationCount: decision.corroborationCount,
    detail: decision.reason,
  }
}

/** The zero-task case T2 calls out: a plan with no tasks always needs triage. */
export function needsTriageNote(progress: ProgressFacts): string {
  if (progress.needsTriage !== true) return ""
  return " The plan needs triage: it declares zero tasks, so no signal can corroborate its completion."
}
