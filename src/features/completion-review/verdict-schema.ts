/**
 * The single completion-review panel-verdict contract.
 *
 * The review-work panel returns a verdict in this shape and the
 * `completion_review` write action consumes its `modelDimensions` (plus
 * `planName` and `generatedAt`). The MODEL dimension ids are derived from
 * `RUBRIC_DIMENSIONS` so the contract can never drift from the rubric: the
 * deterministic dimensions are code-computed by the tool and are rejected as
 * panel input.
 *
 * Pure: no filesystem, no I/O, no clock. `generatedAt` stays caller-supplied.
 */
import { z } from "zod"
import type { AdmissionDecision } from "./admission-gate"
import { RUBRIC_DIMENSIONS } from "./rubric-dimensions"

const MODEL_DIMENSIONS = RUBRIC_DIMENSIONS.filter((dimension) => dimension.kind === "MODEL")

export const completionReviewModelDimensionScoreSchema = z.strictObject({
  score: z.number().min(0).max(1).describe("MODEL dimension score in 0..1"),
  rationale: z.string().optional().describe("Optional reviewer rationale for the dimension"),
})

function buildModelDimensionsShape(): Record<
  string,
  typeof completionReviewModelDimensionScoreSchema
> {
  const shape: Record<string, typeof completionReviewModelDimensionScoreSchema> = {}
  for (const dimension of MODEL_DIMENSIONS) {
    shape[dimension.id] = completionReviewModelDimensionScoreSchema
  }
  return shape
}

/**
 * The MODEL dimensions keyed by rubric id. Strict: every MODEL dimension is
 * required and deterministic/unknown ids are rejected.
 */
export const completionReviewModelDimensionsSchema = z.strictObject(buildModelDimensionsShape())

const gateDisagreementSchema = z.strictObject({
  checkboxesSaysComplete: z.boolean(),
  corroborationSaysComplete: z.boolean(),
  resolved: z.literal("proceed"),
  reason: z.string(),
})

/** Echo of the gather action's `admission` decision — the same shape `evaluateAdmission` returns. */
export const completionReviewAdmissionSchema: z.ZodType<AdmissionDecision> = z.strictObject({
  outcome: z.enum(["admitted", "refused"]),
  admittedBy: z.enum(["checkboxes", "corroboration"]).nullable(),
  gateState: z.enum(["agree", "disagree", "unavailable"]),
  gateEvidence: z.enum(["corroborated", "unavailable"]),
  gateDisagreement: gateDisagreementSchema.nullable(),
  reason: z.string(),
  refuseCause: z.enum(["vacuous_completeness", "execution_incomplete"]).nullable(),
  corroborationCount: z.number().int().nonnegative(),
  signalsPresent: z.strictObject({
    linkedTerminalTasks: z.number().int().nonnegative(),
    notepadCompletionStamps: z.number().int().nonnegative(),
  }),
})

export const completionReviewVerdictSchema = z.strictObject({
  planName: z.string().min(1),
  modelDimensions: completionReviewModelDimensionsSchema,
  generatedAt: z.string().optional(),
  admission: completionReviewAdmissionSchema,
})

export type CompletionReviewVerdict = z.infer<typeof completionReviewVerdictSchema>

function describeModelDimensions(): string[] {
  return MODEL_DIMENSIONS.map(
    (dimension) =>
      `  ${dimension.id} (dimension ${dimension.index}, ${dimension.title}): { score: number in 0..1, rationale?: string }`,
  )
}

/**
 * Prompt-facing description of the verdict contract, built from the same
 * `RUBRIC_DIMENSIONS` table as the schema. The `/completion-review` template
 * interpolates this so it never duplicates the MODEL dimension list.
 */
export const COMPLETION_REVIEW_VERDICT_SCHEMA_DESCRIPTION = [
  "Panel verdict contract (Zod schema: completion-review/verdict-schema.ts):",
  "  planName: string",
  "  modelDimensions: {",
  ...describeModelDimensions(),
  "  }",
  "  generatedAt?: ISO-8601 string",
  '  admission: the admission decision echoed from the completion_review "gather" result',
  '    { outcome: "admitted" | "refused", admittedBy: "checkboxes" | "corroboration" | null,',
  '      gateState: "agree" | "disagree" | "unavailable", gateEvidence: "corroborated" | "unavailable",',
  '      gateDisagreement: { checkboxesSaysComplete, corroborationSaysComplete, resolved: "proceed", reason } | null,',
  '      reason: string, refuseCause: "vacuous_completeness" | "execution_incomplete" | null,',
  "      corroborationCount: number, signalsPresent: { linkedTerminalTasks: number, notepadCompletionStamps: number } }",
].join("\n")
