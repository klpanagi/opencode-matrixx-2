export const COMPLETION_REVIEW_TOOL_NAME = "completion_review"

export const COMPLETION_REVIEW_ACTIONS = ["gather", "write"] as const

export type CompletionReviewAction = (typeof COMPLETION_REVIEW_ACTIONS)[number]

export const COMPLETION_REVIEW_ERROR_CODES = {
  invalidPlanName: "invalid_plan_name",
  planNotFound: "plan_not_found",
  readFailed: "read_failed",
  planNotComplete: "plan_not_complete",
  planNotScorable: "plan_not_scorable",
  invalidModelDimension: "invalid_model_dimension",
  invalidGeneratedAt: "invalid_generated_at",
  writeFailed: "write_failed",
  internalError: "internal_error",
} as const

export type CompletionReviewErrorCode =
  (typeof COMPLETION_REVIEW_ERROR_CODES)[keyof typeof COMPLETION_REVIEW_ERROR_CODES]
