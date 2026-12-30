import { existsSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { z } from "zod"
import { type AdmissionDecision, evaluateAdmission } from "../../features/completion-review/admission-gate"
import { detectMissingModelSections } from "../../features/completion-review/degradation-model"
import { gatherCompletionReviewInputs } from "../../features/completion-review/gather"
import type { GatheredReviewInputs } from "../../features/completion-review/gather-types"
import { assembleReviewInput, type ModelDimensionScore } from "../../features/completion-review/report-assembly"
import {
  REVIEWS_DIR,
  reviewReportPath,
  reviewSidecarPath,
  writeReviewReport,
} from "../../features/completion-review/report-write"
import { RUBRIC_DIMENSIONS } from "../../features/completion-review/rubric-dimensions"
import { readPlanFile, readPlanFileSpan } from "../../features/mission-state"
import type { MatrixxContext } from "../../plugin/tool/context"
import { defineTool, type MatrixxToolDefinition } from "../../shared/tool/define-tool"
import { MAX_PLAN_FILE_BYTES } from "../plan/constants"
import { buildSectionIndex } from "../plan/section-index"
import { resolveDirectory, validatePlanFilePath } from "../plan/types"
import {
  COMPLETION_REVIEW_ACTIONS,
  COMPLETION_REVIEW_ERROR_CODES,
  COMPLETION_REVIEW_TOOL_NAME,
} from "./constants"
import type {
  CompletionReviewGatherPayload,
  CompletionReviewModelDimensionsArg,
  CompletionReviewReportPaths,
  CompletionReviewWritePayload,
} from "./types"

const { invalidPlanName, invalidGeneratedAt, invalidModelDimension, planNotComplete, planNotFound, planNotScorable, readFailed, writeFailed, internalError } =
  COMPLETION_REVIEW_ERROR_CODES

const ALL_DIMENSION_IDS = new Set(RUBRIC_DIMENSIONS.map((dimension) => dimension.id))
const MODEL_DIMENSION_IDS = new Set(
  RUBRIC_DIMENSIONS.filter((dimension) => dimension.kind === "MODEL").map((dimension) => dimension.id),
)

interface PlanState {
  planPath: string
  content: string
  gathered: GatheredReviewInputs
  decision: AdmissionDecision
  sections: ReturnType<typeof buildSectionIndex>
  missingModelSections: string[]
}

type PlanLoadResult =
  | { ok: true; state: PlanState }
  | { ok: false; response: Record<string, unknown> }

function failure(error: string, message: string, extra: Record<string, unknown> = {}): { ok: false; response: Record<string, unknown> } {
  return { ok: false, response: { error, message, ...extra } }
}

function loadPlanState(directory: string, planName: string): PlanLoadResult {
  const validation = validatePlanFilePath(join(".matrixx", "plans", `${planName}.md`), directory)
  if ("error" in validation) {
    return failure(invalidPlanName, validation.error, { planName })
  }
  const planPath = validation.resolved
  if (!existsSync(planPath)) {
    return failure(planNotFound, `Plan not found: ${planPath}`, { planName })
  }
  const content = readPlanFile(planPath, MAX_PLAN_FILE_BYTES) ?? readPlanFileSpan(planPath)
  if (content === null) {
    return failure(readFailed, `Plan could not be read: ${planPath}`, { planName })
  }
  const gathered = gatherCompletionReviewInputs({ directory, planPath })
  const decision = evaluateAdmission({ progress: gathered.progress, admission: gathered.admission })
  if (decision.outcome === "refused" || gathered.progress.isComplete !== true || gathered.progress.needsTriage === true) {
    return failure(planNotComplete, decision.reason, {
      planName,
      progress: gathered.progress,
      admission: decision,
    })
  }
  const sections = buildSectionIndex(content)
  return {
    ok: true,
    state: {
      planPath,
      content,
      gathered,
      decision,
      sections,
      missingModelSections: detectMissingModelSections(sections),
    },
  }
}

function reportPathsFor(directory: string, planName: string): CompletionReviewReportPaths {
  return {
    reviewsDir: join(directory, REVIEWS_DIR),
    reviewsDirRelative: REVIEWS_DIR,
    report: reviewReportPath(planName, directory),
    sidecar: reviewSidecarPath(planName, directory),
    reportRelative: reviewReportPath(planName),
    sidecarRelative: reviewSidecarPath(planName),
  }
}

function gatherPayload(directory: string, state: PlanState): CompletionReviewGatherPayload {
  const { gathered } = state
  return {
    action: "gather",
    planName: gathered.planName,
    planPath: state.planPath,
    progress: gathered.progress,
    admission: state.decision,
    gathered,
    missingModelSections: state.missingModelSections,
    reportPaths: reportPathsFor(directory, gathered.planName),
  }
}

interface NormalizeModelArgs {
  modelScores?: Record<string, number>
  modelDimensions?: CompletionReviewModelDimensionsArg
  rationales?: Record<string, string>
}

type NormalizedModelDimensions =
  | { ok: true; dimensions: Record<string, ModelDimensionScore> }
  | { ok: false; message: string }

function normalizeModelDimensions(args: NormalizeModelArgs): NormalizedModelDimensions {
  const dimensions: Record<string, ModelDimensionScore> = {}
  // Model input accepts ONLY the panel's MODEL dimensions. A known
  // deterministic id is computed by the tool and must be refused by name, not
  // silently dropped; an unknown id is refused as unknown.
  const validateId = (id: string): string | null => {
    if (MODEL_DIMENSION_IDS.has(id)) return null
    if (ALL_DIMENSION_IDS.has(id)) {
      return `deterministic dimension id is computed by the tool and cannot be supplied: ${id}`
    }
    return `unknown dimension id: ${id}`
  }

  if (args.modelScores !== undefined) {
    for (const [id, score] of Object.entries(args.modelScores)) {
      const error = validateId(id)
      if (error !== null) return { ok: false, message: error }
      dimensions[id] = { score }
    }
  }
  if (args.modelDimensions !== undefined) {
    for (const [id, value] of Object.entries(args.modelDimensions)) {
      const error = validateId(id)
      if (error !== null) return { ok: false, message: error }
      dimensions[id] =
        typeof value === "number"
          ? { score: value }
          : {
              score: value.score,
              ...(value.rationale === undefined ? {} : { rationale: value.rationale }),
            }
    }
  }
  if (args.rationales !== undefined) {
    for (const [id, rationale] of Object.entries(args.rationales)) {
      const error = validateId(id)
      if (error !== null) return { ok: false, message: error }
      const existing = dimensions[id]
      if (existing !== undefined) dimensions[id] = { ...existing, rationale }
    }
  }
  return { ok: true, dimensions }
}

function normalizeGeneratedAt(value: string | undefined): { ok: true; generatedAt: string } | { ok: false; message: string } {
  if (value === undefined) return { ok: true, generatedAt: new Date().toISOString() }
  if (value.trim() === "" || Number.isNaN(Date.parse(value))) {
    return { ok: false, message: `generatedAt must be an ISO-8601 timestamp: ${value}` }
  }
  return { ok: true, generatedAt: value }
}

const modelDimensionValue = z.union([
  z.number().describe("MODEL dimension score in 0..1"),
  z.object({
    score: z.number().describe("MODEL dimension score in 0..1"),
    rationale: z.string().optional().describe("Optional reviewer rationale for the dimension"),
  }),
])

export function createCompletionReviewTool(ctx?: MatrixxContext): MatrixxToolDefinition {
  return defineTool(COMPLETION_REVIEW_TOOL_NAME, {
    description: `Evaluate or record a post-execution completion review for one plan under .matrixx/plans/<planName>.md. Action "gather" is READ-ONLY: validates the plan, gathers facts, evaluates the admission gate, detects missing MODEL sections, and returns progress, admission decision, gathered facts, missingModelSections, and report paths; it refuses incomplete/vacuous plans and writes nothing. Action "write" recomputes the deterministic rubric itself from the plan and gathered facts, accepts only the panel's MODEL dimensions (2,3,4,6,8: guardrail-adherence, goal-attainment, completeness, verifiability, estimate-calibration) via modelDimensions or modelScores, evaluates the full rubric, and writes .matrixx/reviews/<planName>.md plus .json sidecar. It NEVER writes the plan file and writes no report for an incomplete or unknown plan.`,
    args: {
      action: z.enum(COMPLETION_REVIEW_ACTIONS).describe('"gather" (read-only) or "write" (create the report and sidecar)'),
      planName: z
        .string()
        .describe("Kebab-case plan name without extension or path; resolved to .matrixx/plans/<planName>.md"),
      modelDimensions: z
        .record(z.string(), modelDimensionValue)
        .optional()
        .describe("MODEL dimension scores keyed by dimension id; { score, rationale? } or a bare score"),
      modelScores: z
        .record(z.string(), z.number())
        .optional()
        .describe("Alternate MODEL dimension map of dimension id to number"),
      rationales: z
        .record(z.string(), z.string())
        .optional()
        .describe("Optional rationales keyed by MODEL dimension id"),
      generatedAt: z
        .string()
        .optional()
        .describe("ISO-8601 timestamp for the report; defaults to now when omitted"),
    },
    execute: async (args, context) => {
      try {
        const directory = resolveDirectory(context, ctx)
        const planName = args.planName
        const loaded = loadPlanState(directory, planName)
        if (!loaded.ok) return JSON.stringify(loaded.response)
        const { state } = loaded

        if (args.action === "gather") {
          return JSON.stringify(gatherPayload(directory, state))
        }

        const model = normalizeModelDimensions(args)
        if (!model.ok) {
          return JSON.stringify({ error: invalidModelDimension, message: model.message })
        }
        const generated = normalizeGeneratedAt(args.generatedAt)
        if (!generated.ok) {
          return JSON.stringify({ error: invalidGeneratedAt, message: generated.message })
        }

        const assembled = assembleReviewInput({
          content: state.content,
          sections: state.sections,
          gathered: state.gathered,
          directory,
          modelDimensions: model.dimensions,
          missingModelSections: state.missingModelSections,
          generatedAt: generated.generatedAt,
        })
        if (!assembled.ok) {
          return JSON.stringify({
            error: planNotScorable,
            message: assembled.message,
            progress: state.gathered.progress,
            admission: state.decision,
          })
        }

        mkdirSync(join(directory, REVIEWS_DIR), { recursive: true })
        const written = writeReviewReport(assembled.reviewInput, directory)
        if (!written.ok) {
          return JSON.stringify({ error: writeFailed, message: written.error })
        }
        const payload: CompletionReviewWritePayload = {
          action: "write",
          ok: true,
          planName: state.gathered.planName,
          planPath: state.planPath,
          reportPath: written.reportPath,
          sidecarPath: written.sidecarPath,
          score: assembled.reviewInput.score,
          generatedAt: generated.generatedAt,
          admission: state.decision,
          missingModelSections: state.missingModelSections,
        }
        return JSON.stringify(payload)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return JSON.stringify({ error: internalError, message })
      }
    },
  })
}

