/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"

import {
  type AdmissionDecision,
  evaluateAdmission,
} from "../../../src/features/completion-review/admission-gate"
import type { AdmissionFacts, ProgressFacts } from "../../../src/features/completion-review/gather-types"
import { RUBRIC_DIMENSIONS } from "../../../src/features/completion-review/rubric-dimensions"
import {
  COMPLETION_REVIEW_VERDICT_SCHEMA_DESCRIPTION,
  completionReviewModelDimensionsSchema,
  completionReviewVerdictSchema,
  type CompletionReviewVerdict,
} from "../../../src/features/completion-review/verdict-schema"

const REPO_ROOT = resolve(import.meta.dir, "../../..")
const MODEL_IDS = RUBRIC_DIMENSIONS.filter((dimension) => dimension.kind === "MODEL").map(
  (dimension) => dimension.id,
)
const DETERMINISTIC_IDS = RUBRIC_DIMENSIONS.filter(
  (dimension) => dimension.kind === "DETERMINISTIC",
).map((dimension) => dimension.id)

const terminal = (id: string) => ({ id, status: "completed", terminal: true })

function greenAdmission(): AdmissionDecision {
  const linked = [terminal("T-1"), terminal("T-2")]
  const progress: ProgressFacts = {
    total: 2,
    completed: 2,
    remaining: 0,
    isComplete: true,
    needsTriage: false,
  }
  const facts: AdmissionFacts = {
    linkedTerminalTasks: linked,
    notepadCompletionStamps: [],
    notepads: [],
    corroborationCount: linked.length,
  }
  return evaluateAdmission({ progress, admission: facts })
}

function disagreeingAdmission(): AdmissionDecision {
  const progress: ProgressFacts = {
    total: 4,
    completed: 4,
    remaining: 0,
    isComplete: true,
    needsTriage: false,
  }
  const facts: AdmissionFacts = {
    linkedTerminalTasks: [terminal("T-1")],
    notepadCompletionStamps: [],
    notepads: [],
    corroborationCount: 1,
  }
  return evaluateAdmission({ progress, admission: facts })
}

function modelDimensions(): Record<string, { score: number; rationale?: string }> {
  const dimensions: Record<string, { score: number; rationale?: string }> = {}
  for (const id of MODEL_IDS) dimensions[id] = { score: 0.8, rationale: `${id} rationale` }
  return dimensions
}

function validVerdict(): Record<string, unknown> {
  return {
    planName: "demo-plan",
    modelDimensions: modelDimensions(),
    generatedAt: "2026-12-28T00:00:00.000Z",
    admission: greenAdmission(),
  }
}

describe("completion-review verdict schema", () => {
  test("accepts a valid verdict: planName + all 5 MODEL dimensions + admission echo", () => {
    //#given a verdict carrying every MODEL dimension and the gather admission decision
    const verdict = validVerdict()

    //#when parsed by the schema
    const parsed: CompletionReviewVerdict = completionReviewVerdictSchema.parse(verdict)

    //#then every field survives and the admission echo matches the gate's decision
    expect(parsed.planName).toBe("demo-plan")
    expect(Object.keys(parsed.modelDimensions).sort()).toEqual([...MODEL_IDS].sort())
    expect(parsed.admission.outcome).toBe("admitted")
    expect(parsed.admission.gateState).toBe("agree")
    expect(parsed.generatedAt).toBe("2026-12-28T00:00:00.000Z")
  })

  test("accepts an admission echo carrying a gateDisagreement", () => {
    //#given a conflicting admission decision with a populated gateDisagreement
    const admission = disagreeingAdmission()
    const verdict = { ...validVerdict(), admission }

    //#when parsed by the verdict schema
    const parsed = completionReviewVerdictSchema.parse(verdict)

    //#then the diagnostic disagreement survives the echo
    expect(parsed.admission.gateState).toBe("disagree")
    expect(parsed.admission.gateDisagreement?.resolved).toBe("proceed")
  })

  test("rejects a verdict missing a MODEL dimension id", () => {
    //#given a verdict with one MODEL dimension removed
    const verdict = validVerdict()
    const dimensions = verdict.modelDimensions as Record<string, unknown>
    const firstId = MODEL_IDS[0]
    if (firstId === undefined) throw new Error("expected at least one MODEL dimension")
    delete dimensions[firstId]

    //#when parsed
    const result = completionReviewVerdictSchema.safeParse(verdict)

    //#then the missing MODEL dimension is rejected
    expect(result.success).toBe(false)
  })

  test("rejects an unknown dimension id", () => {
    //#given a verdict carrying a dimension id the rubric does not define
    const verdict = validVerdict()
    const dimensions = verdict.modelDimensions as Record<string, unknown>
    dimensions["not-a-rubric-dimension"] = { score: 0.5 }

    //#when parsed
    const result = completionReviewVerdictSchema.safeParse(verdict)

    //#then the unknown id is rejected
    expect(result.success).toBe(false)
  })

  test("rejects deterministic dimension ids as model input", () => {
    //#given a verdict with every MODEL dimension plus a deterministic rubric id
    for (const deterministicId of DETERMINISTIC_IDS) {
      const verdict = validVerdict()
      const dimensions = verdict.modelDimensions as Record<string, unknown>
      dimensions[deterministicId] = { score: 0.5 }

      //#when parsed
      const result = completionReviewVerdictSchema.safeParse(verdict)

      //#then the deterministic id is not accepted as a MODEL dimension
      expect(result.success).toBe(false)
    }
  })

  test("schema's MODEL dimension id set equals RUBRIC_DIMENSIONS MODEL ids", () => {
    //#given the schema's declared MODEL keys and the rubric's MODEL ids
    const schemaIds = Object.keys(completionReviewModelDimensionsSchema.shape)
    const rubricModelIds = RUBRIC_DIMENSIONS.filter((d) => d.kind === "MODEL").map((d) => d.id)

    //#when compared
    //#then the schema derives its dimensions from the ruby table with no drift
    expect([...schemaIds].sort()).toEqual([...rubricModelIds].sort())
    expect(schemaIds).toHaveLength(5)
  })

  test("rejects an invalid score (out of range or wrong type)", () => {
    //#given MODEL dimensions carrying invalid score values
    const invalidScores: unknown[] = [-0.1, 1.1, "0.5", Number.NaN, Number.POSITIVE_INFINITY]

    for (const score of invalidScores) {
      const dimensions = modelDimensions() as Record<string, unknown>
      const firstId = MODEL_IDS[0]
      if (firstId === undefined) throw new Error("expected at least one MODEL dimension")
      dimensions[firstId] = { score }

      //#when parsed
      const result = completionReviewModelDimensionsSchema.safeParse(dimensions)

      //#then the invalid score is rejected
      expect(result.success).toBe(false)
    }
  })

  test("rejects an admission echo with an invalid outcome", () => {
    //#given a verdict whose admission outcome is outside the gate's union
    const verdict = validVerdict()
    verdict.admission = { ...greenAdmission(), outcome: "approved" }

    //#when parsed
    const result = completionReviewVerdictSchema.safeParse(verdict)

    //#then the invalid admission is rejected
    expect(result.success).toBe(false)
  })

  test("prompt description is derived from RUBRIC_DIMENSIONS and names the admission echo", () => {
    //#given the prompt-facing verdict description
    const description = COMPLETION_REVIEW_VERDICT_SCHEMA_DESCRIPTION

    //#when read
    //#then every MODEL id appears and no deterministic id is listed as panel input
    for (const id of MODEL_IDS) expect(description).toContain(id)
    for (const id of DETERMINISTIC_IDS) expect(description).not.toContain(id)
    expect(description).toContain("planName")
    expect(description).toContain("admission")
    expect(description).toContain("modelDimensions")
  })

  test("verdict-schema module is pure (no filesystem imports or reads)", () => {
    //#given the verdict-schema source file
    const source = readFileSync(
      join(REPO_ROOT, "src/features/completion-review/verdict-schema.ts"),
      "utf8",
    )

    //#when scanned for I/O
    //#then it imports nothing from node:fs and performs no file operations
    expect(source).not.toMatch(/from\s+"node:(fs|path)"/)
    expect(source).not.toMatch(/require\(\s*["'](node:)?fs["']\s*\)/)
    expect(source).not.toMatch(/readFileSync|writeFileSync|mkdirSync|existsSync/)
  })
})
