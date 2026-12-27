import type { AdmissionDecision } from "../../features/completion-review/admission-gate"
import type { GatheredReviewInputs, ProgressFacts } from "../../features/completion-review/gather-types"
import type { ModelDimensionScore } from "../../features/completion-review/report-assembly"
import type { ReviewScoreHeadline } from "../../features/completion-review/report-types"
import type { CompletionReviewAction, CompletionReviewErrorCode } from "./constants"

export interface CompletionReviewReportPaths {
  reviewsDir: string
  reviewsDirRelative: string
  report: string
  sidecar: string
  reportRelative: string
  sidecarRelative: string
}

export interface CompletionReviewErrorPayload {
  error: CompletionReviewErrorCode
  message: string
  progress?: ProgressFacts
  admission?: AdmissionDecision
  planName?: string
}

export interface CompletionReviewGatherPayload {
  action: Extract<CompletionReviewAction, "gather">
  planName: string
  planPath: string
  progress: ProgressFacts
  admission: AdmissionDecision
  gathered: GatheredReviewInputs
  missingModelSections: string[]
  reportPaths: CompletionReviewReportPaths
}

export interface CompletionReviewWritePayload {
  action: Extract<CompletionReviewAction, "write">
  ok: true
  planName: string
  planPath: string
  reportPath: string
  sidecarPath: string
  score: ReviewScoreHeadline
  generatedAt: string
  admission: AdmissionDecision
  missingModelSections: string[]
}

export type CompletionReviewModelDimensionInput = ModelDimensionScore

export type CompletionReviewModelDimensionsArg = Record<
  string,
  number | CompletionReviewModelDimensionInput
>

export type CompletionReviewPayload =
  | CompletionReviewGatherPayload
  | CompletionReviewWritePayload
  | CompletionReviewErrorPayload
