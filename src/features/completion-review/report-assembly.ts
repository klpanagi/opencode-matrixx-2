/**
 * Assembles a renderer-ready `ReviewInput` from gathered facts, the plan
 * content, and the MODEL dimensions supplied by the review panel.
 *
 * The deterministic half is recomputed here from the plan plus gathered facts;
 * caller-supplied deterministic values are never accepted. The evaluator stays
 * the owner of scoring, and the report writer stays the owner of serialization.
 */
import type { PlanSectionIndexEntry } from "../../tools/plan/types"
import { parsePlanTimeBaseline } from "./calibration-baseline"
import { collectObservedExecutionFacts } from "./calibration-observed"
import { renderCalibrationComparison } from "./calibration-render"
import type { ReviewInput as EvaluatorReviewInput } from "./degradation-evaluate"
import { evaluateReview } from "./degradation-evaluate"
import type { DimensionState, ScoredReview } from "./degradation-types"
import type { GatheredReviewInputs } from "./gather-types"
import { buildDeterministicInputs } from "./report-deterministics"
import { classifyFindings } from "./report-taxonomy"
import type {
  CoverageClass,
  ReviewInput as ReportReviewInput,
  ReviewCalibration,
  ReviewDimension,
  ReviewFinding,
  ReviewProvenance,
  ReviewScoreHeadline,
} from "./report-types"
import { RUBRIC_DIMENSIONS } from "./rubric-dimensions"
import type { DeterministicInputs, DimensionResult } from "./rubric-types"

export interface ModelDimensionScore {
  score: number
  rationale?: string
}

export interface AssembleReviewInputParams {
  content: string
  sections: readonly PlanSectionIndexEntry[]
  gathered: GatheredReviewInputs
  directory: string
  modelDimensions: Readonly<Record<string, ModelDimensionScore>>
  missingModelSections: readonly string[]
  generatedAt: string
}

export type AssembleReviewInputResult =
  | { ok: true; reviewInput: ReportReviewInput; outcome: ScoredReview }
  | { ok: false; error: "plan_not_scorable"; message: string }

const RUBRIC_BY_ID = new Map(RUBRIC_DIMENSIONS.map((dimension) => [dimension.id, dimension]))
const DOD_RESULT_KEYS = ["allPass", "avgPass", "gap", "dodTotal", "passed", "failed", "unverifiable"] as const

type Signals = Record<string, number | boolean | string | undefined>

function isSignalValue(value: unknown): value is number | boolean | string {
  return typeof value === "number" || typeof value === "boolean" || typeof value === "string"
}

function signalsFor(dimension: DimensionState): Signals | undefined {
  if (dimension.result.status !== "scored") return undefined
  const signals: Signals = { ...(dimension.result.signals ?? {}) }
  const record = dimension.result as unknown as Record<string, unknown>
  for (const key of DOD_RESULT_KEYS) {
    const value = record[key]
    if (isSignalValue(value)) signals[key] = value
  }
  if (dimension.excludedItems > 0) signals.excludedItems = dimension.excludedItems
  return Object.keys(signals).length > 0 ? signals : undefined
}

function describeSignals(signals: Signals): string {
  return Object.entries(signals)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(", ")
}

function rationaleFor(
  dimension: DimensionState,
  result: DimensionResult,
  signals: Signals | undefined,
  modelDimensions: Readonly<Record<string, ModelDimensionScore>>,
): string {
  if (result.status === "unscorable") return result.reason
  if (dimension.kind === "MODEL") {
    const supplied = modelDimensions[dimension.id]?.rationale?.trim()
    if (supplied !== undefined && supplied !== "") return supplied
    return `model score ${result.score.toFixed(2)} supplied by the review panel`
  }
  if (signals !== undefined) return `deterministic signals: ${describeSignals(signals)}`
  return `deterministic score ${result.score.toFixed(2)} computed from gathered facts`
}

function toReviewDimensions(
  dimensions: readonly DimensionState[],
  modelDimensions: Readonly<Record<string, ModelDimensionScore>>,
): ReviewDimension[] {
  return dimensions.map((dimension) => {
    const rubric = RUBRIC_BY_ID.get(dimension.id)
    const result = dimension.result
    const signals = signalsFor(dimension)
    const outcome = result.status === "scored" ? "scored" : "unscorable"
    return {
      index: dimension.index,
      id: dimension.id,
      title: rubric?.title ?? dimension.id,
      kind: dimension.kind,
      weight: dimension.weight,
      outcome,
      score: result.status === "scored" ? result.score : null,
      rationale: rationaleFor(dimension, result, signals, modelDimensions),
      ...(signals === undefined ? {} : { signals }),
    }
  })
}

function coverageClassFor(gathered: GatheredReviewInputs): CoverageClass {
  return gathered.admission.notepadCompletionStamps.length > 0 ? "post-capture" : "legacy"
}

function buildCalibration(
  content: string,
  gathered: GatheredReviewInputs,
): { complexity: ReviewCalibration; effort: ReviewCalibration } {
  const baseline = parsePlanTimeBaseline(content)
  const observed = collectObservedExecutionFacts({
    progress: gathered.progress,
    drift: gathered.drift,
    notepadBlockerEntries: 0,
  })
  const observedText = `${observed.tasksExecuted} tasks executed, ${observed.filesTouched} files touched, ${observed.notepadBlockerEntries} notepad Blockers`
  const rendered = renderCalibrationComparison({ baseline, observed })
  return {
    complexity: {
      planned: baseline.complexity?.verbatim ?? null,
      observed: observedText,
      comparison: null,
      note: rendered.complexity,
    },
    effort: {
      planned: baseline.effort?.verbatim ?? null,
      observed: observedText,
      comparison: null,
      note: rendered.requiredEffort,
    },
  }
}

function toProvenance(
  gathered: GatheredReviewInputs,
  evidence: DeterministicInputs["evidence"],
): ReviewProvenance {
  return {
    gather: gathered.provenance,
    evidence: [...new Set(evidence.map((item) => item.provenance))],
  }
}

export function assembleReviewInput(params: AssembleReviewInputParams): AssembleReviewInputResult {
  const { content, sections, gathered, directory, modelDimensions, missingModelSections, generatedAt } = params
  const deterministicInputs = buildDeterministicInputs({ content, sections, gathered, directory })
  const modelScores: Partial<Record<string, number>> = {}
  for (const [id, dimension] of Object.entries(modelDimensions)) {
    modelScores[id] = dimension.score
  }
  const evaluatorInput: EvaluatorReviewInput = {
    progress: gathered.progress,
    deterministicInputs,
    modelScores,
    missingModelSections,
  }
  const outcome = evaluateReview(evaluatorInput)
  if (outcome.kind !== "scored") {
    return { ok: false, error: "plan_not_scorable", message: outcome.reason }
  }
  // A "scored" review whose denominator is 0 measured nothing at all. Rendering
  // it would print `score 0.00 / grade 0` — a number that is not a measurement
  // but an absence — which contradicts the rule that unscorable is never
  // rendered as 0. Refuse the write instead; the tool maps this onto the
  // `plan_not_scorable` error payload before any file is created.
  if (outcome.denominator.scoredWeight === 0) {
    return {
      ok: false,
      error: "plan_not_scorable",
      message:
        "no dimension could be scored: supply the review panel's MODEL dimension scores (scored weight is 0 of 1.00)",
    }
  }

  const dimensions = toReviewDimensions(outcome.dimensions, modelDimensions)
  const findings: ReviewFinding[] = classifyFindings(dimensions)
  const score: ReviewScoreHeadline = {
    value: outcome.score,
    grade: outcome.grade,
    scoredWeight: outcome.denominator.scoredWeight,
    dimensionCount: dimensions.length,
  }
  const calibration = buildCalibration(content, gathered)
  const reviewInput: ReportReviewInput = {
    planPath: gathered.planPath,
    planName: gathered.planName,
    generatedAt,
    coverageClass: coverageClassFor(gathered),
    progress: gathered.progress,
    admission: gathered.admission,
    attribution: gathered.attribution,
    provenance: toProvenance(gathered, deterministicInputs.evidence),
    score,
    dimensions,
    complexity: calibration.complexity,
    effort: calibration.effort,
    findings,
  }
  return { ok: true, reviewInput, outcome }
}
