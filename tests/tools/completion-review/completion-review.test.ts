/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MatrixxConfig } from "../../../src/config"
import type { MatrixxContext } from "../../../src/plugin/tool/context"
import type { SkillContext } from "../../../src/plugin/tool/skill-context"
import { createToolCatalog } from "../../../src/plugin/tool/tool-catalog"
import { createCompletionReviewTool } from "../../../src/tools/completion-review"
import { notepadContent, runtimeTaskFile } from "../../features/completion-review/gather-fixtures"

const PLAN_NAME = "fixture-completed-plan"
const PLAN_PATH = join(".matrixx", "plans", `${PLAN_NAME}.md`)
const REQUIRED_PARTS = ["## Summary", "## Score", "## Complexity", "## Required Effort"]

const TEST_ABORT = new AbortController()

function testContext(directory: string): MatrixxContext {
  return {
    sessionID: "test-session-completion-review",
    messageID: "test-message-completion-review",
    agent: "test-agent",
    abort: TEST_ABORT.signal,
    directory,
    worktree: directory,
  } as unknown as MatrixxContext
}

function completedPlanText(checked = true): string {
  const box = checked ? "x" : " "
  return `# Fixture Completed Plan

**Estimated Effort**: 1 session

## Work Objectives

### Core Objective
Ship the completion_review tool.

### Concrete Deliverables
- src/a.ts

### Must NOT Have (Guardrails)
- Never write into the plan file

### Test Decision
- **Automated tests**: TDD

## TODOs

- [${box}] 1. Implement the thing
- [${box}] 2. Test the thing

## Definition of Done

- [x] acceptance criterion 1
- [x] acceptance criterion 2
`
}

function vacuousPlanText(): string {
  return `# Vacuous Plan

## Work Objectives

### Core Objective
No checkbox work at all.
`
}

function md5File(path: string): string {
  return createHash("md5").update(readFileSync(path)).digest("hex")
}

function writeTasksAndNotepad(root: string, planName: string): void {
  const taskDir = join(root, ".matrixx", "tasks")
  mkdirSync(taskDir, { recursive: true })
  for (let i = 1; i <= 2; i += 1) {
    const id = `T-fixture-${i}`
    const task = runtimeTaskFile({
      id,
      subject: `Fixture task ${i}`,
      status: "completed",
      planName,
      threadID: "ses-fixture",
    })
    writeFileSync(join(taskDir, `${id}.json`), JSON.stringify(task), "utf-8")
  }
  const notepadDir = join(root, ".matrixx", "notepads", planName)
  mkdirSync(notepadDir, { recursive: true })
  writeFileSync(
    join(notepadDir, "task-1.md"),
    notepadContent({ taskId: "T-fixture-1", stamped: true }),
    "utf-8",
  )
}

let dir = ""
let tool: ReturnType<typeof createCompletionReviewTool>

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "completion-review-tool-"))
  mkdirSync(join(dir, ".matrixx", "plans"), { recursive: true })
  tool = createCompletionReviewTool()
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

async function gather(planName: string): Promise<Record<string, unknown>> {
  const raw = await tool.execute({ action: "gather", planName }, testContext(dir))
  return JSON.parse(String(raw)) as Record<string, unknown>
}

async function write(planName: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const raw = await tool.execute(
    {
      action: "write",
      planName,
      generatedAt: "2026-12-28T00:00:00.000Z",
      modelDimensions: {
        "guardrail-adherence": { score: 1, rationale: "guardrails respected" },
        "goal-attainment": { score: 0.8, rationale: "goal delivered" },
        completeness: { score: 0.9, rationale: "most requirements covered" },
        verifiability: { score: 0.8, rationale: "acceptance criteria are checkable" },
        "estimate-calibration": { score: 0.7, rationale: "roughly on estimate" },
      },
      ...extra,
    },
    testContext(dir),
  )
  return JSON.parse(String(raw)) as Record<string, unknown>
}

describe("completion_review gather", () => {
  test("returns plan facts, admission, missing sections and report paths without writing", async () => {
    //#given a completed plan with linked terminal tasks and a stamped notepad
    writeFileSync(join(dir, PLAN_PATH), completedPlanText(), "utf-8")
    writeTasksAndNotepad(dir, PLAN_NAME)

    //#when the gather action runs
    const result = await gather(PLAN_NAME)

    //#then the payload carries every fact the review panel needs
    expect(result.error).toBeUndefined()
    expect(result.planName).toBe(PLAN_NAME)
    expect(result.planPath).toBe(join(dir, PLAN_PATH))
    expect(result.progress).toMatchObject({ total: 2, completed: 2, remaining: 0, isComplete: true })
    const admission = result.admission as { outcome: string; admittedBy: string | null; gateState: string }
    expect(admission.outcome).toBe("admitted")
    expect(admission.admittedBy).toBe("corroboration")
    expect(admission.gateState).toBe("agree")
    const gathered = result.gathered as {
      tasks: unknown[]
      dod: unknown[]
      attribution: { matches: boolean }
      drift: unknown
      degradation: unknown
      provenance: unknown
    }
    expect(gathered.tasks).toHaveLength(2)
    expect(gathered.dod).toHaveLength(2)
    expect(gathered.attribution.matches).toBe(true)
    expect(gathered.drift).toBeDefined()
    expect(gathered.degradation).toBeDefined()
    expect(gathered.provenance).toBeDefined()
    expect(result.missingModelSections).toEqual([])
    const reportPaths = result.reportPaths as { report: string; sidecar: string; reviewsDir: string }
    expect(reportPaths.report).toBe(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.md`))
    expect(reportPaths.sidecar).toBe(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.json`))
    expect(reportPaths.reviewsDir).toBe(join(dir, ".matrixx", "reviews"))

    //#then gather is read-only: no reviews directory or report was created
    expect(existsSync(join(dir, ".matrixx", "reviews"))).toBe(false)
  })

  test("reports missing MODEL sections from the plan's section index", async () => {
    //#given a completed plan without a guardrails section
    const withoutGuardrails = completedPlanText().replace(
      "### Must NOT Have (Guardrails)\n- Never write into the plan file\n\n",
      "",
    )
    writeFileSync(join(dir, PLAN_PATH), withoutGuardrails, "utf-8")

    //#when gathering
    const result = await gather(PLAN_NAME)

    //#then the absent MODEL section is named
    expect(result.missingModelSections).toEqual(["guardrail-adherence"])
  })
})

describe("completion_review write", () => {
  test("writes the report and sidecar under the resolved project directory and leaves the plan byte-identical", async () => {
    //#given a completed plan with a recorded pre-write digest
    const planAbs = join(dir, PLAN_PATH)
    writeFileSync(planAbs, completedPlanText(), "utf-8")
    writeTasksAndNotepad(dir, PLAN_NAME)
    const md5Before = md5File(planAbs)
    const bytesBefore = readFileSync(planAbs)

    //#when the write action runs with the panel's MODEL dimensions
    const result = await write(PLAN_NAME)

    //#then both artefacts exist under <project>/.matrixx/reviews
    expect(result.error).toBeUndefined()
    expect(result.ok).toBe(true)
    expect(result.reportPath).toBe(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.md`))
    expect(result.sidecarPath).toBe(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.json`))
    expect(existsSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.md`))).toBe(true)
    expect(existsSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.json`))).toBe(true)

    //#then the markdown carries all four required parts
    const markdown = readFileSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.md`), "utf-8")
    for (const part of REQUIRED_PARTS) {
      expect(markdown).toContain(part)
    }

    //#then the sidecar has all 8 dimensions and deterministic dimensions were recomputed
    const sidecar = JSON.parse(readFileSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.json`), "utf-8")) as {
      advisory: boolean
      plan: string
      score: { dimensionCount: number }
      dimensions: Array<{ id: string; kind: string; outcome: string; rationale: string; score: number | null }>
    }
    expect(sidecar.advisory).toBe(true)
    expect(sidecar.plan).toBe(PLAN_NAME)
    expect(sidecar.score.dimensionCount).toBe(8)
    expect(sidecar.dimensions).toHaveLength(8)
    const dod = sidecar.dimensions.find((d) => d.id === "dod-coverage")
    expect(dod?.outcome).toBe("unscorable")
    expect(dod?.rationale).toContain("machine-written evidence")
    const testDecision = sidecar.dimensions.find((d) => d.id === "test-decision-honored")
    expect(testDecision?.outcome).toBe("unscorable")
    expect(testDecision?.rationale).toContain("no test files were observed")
    const guardrail = sidecar.dimensions.find((d) => d.id === "guardrail-adherence")
    expect(guardrail).toMatchObject({ kind: "MODEL", outcome: "scored", score: 1 })

    //#then the plan file is byte-identical and no temporary files remain
    expect(md5File(planAbs)).toBe(md5Before)
    expect(readFileSync(planAbs).equals(bytesBefore)).toBe(true)
    expect(readdirSync(join(dir, ".matrixx", "reviews")).sort()).toEqual([
      `${PLAN_NAME}.json`,
      `${PLAN_NAME}.md`,
    ])
  })

  test("accepts modelScores plus rationales and defaults generatedAt when omitted", async () => {
    //#given a completed plan
    writeFileSync(join(dir, PLAN_PATH), completedPlanText(), "utf-8")

    //#when writing with the alternate modelScores shape and no generatedAt
    const result = await write(PLAN_NAME, {
      generatedAt: undefined,
      modelDimensions: undefined,
      modelScores: {
        "guardrail-adherence": 1,
        "goal-attainment": 0.8,
        completeness: 0.9,
        verifiability: 0.8,
        "estimate-calibration": 0.7,
      },
      rationales: { "goal-attainment": "goal delivered" },
    })

    //#then the report is written with a caller-independent timestamp
    expect(result.ok).toBe(true)
    const markdown = readFileSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.md`), "utf-8")
    expect(markdown).toMatch(/- \*\*Generated\*\*: \d{4}-\d{2}-\d{2}T/)
    const sidecar = JSON.parse(readFileSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.json`), "utf-8")) as {
      dimensions: Array<{ id: string; rationale: string }>
    }
    expect(sidecar.dimensions.find((d) => d.id === "goal-attainment")?.rationale).toBe("goal delivered")
  })
})

describe("completion_review refusal and negative cases", () => {
  test("an incomplete plan returns plan_not_complete for gather and write and creates no report", async () => {
    //#given a plan with two tasks and only one checked
    const planAbs = join(dir, ".matrixx", "plans", `${PLAN_NAME}.md`)
    writeFileSync(planAbs, completedPlanText(false), "utf-8")
    const md5Before = md5File(planAbs)

    //#when gather and write are attempted
    const gathered = await gather(PLAN_NAME)
    const written = await write(PLAN_NAME)

    //#then both refuse clearly and write nothing
    expect(gathered.error).toBe("plan_not_complete")
    expect(written.error).toBe("plan_not_complete")
    expect(String(written.message)).toContain("not complete")
    expect(existsSync(join(dir, ".matrixx", "reviews"))).toBe(false)
    expect(existsSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.md`))).toBe(false)
    expect(existsSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.json`))).toBe(false)
    expect(md5File(planAbs)).toBe(md5Before)
  })

  test("a zero-task plan is refused as not scorable and writes no report", async () => {
    //#given a plan with no checkbox work
    writeFileSync(join(dir, PLAN_PATH), vacuousPlanText(), "utf-8")

    //#when gather and write are attempted
    const gathered = await gather(PLAN_NAME)
    const written = await write(PLAN_NAME)

    //#then the vacuous plan is refused and no file appears
    expect(gathered.error).toBe("plan_not_complete")
    expect(written.error).toBe("plan_not_complete")
    expect(existsSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.md`))).toBe(false)
  })

  test("an unknown plan returns plan_not_found and writes no report", async () => {
    //#given no plan named no-such-plan exists
    //#when gather and write are attempted for it
    const gathered = await gather("no-such-plan")
    const written = await write("no-such-plan")

    //#then both return plan_not_found and the reviews directory is untouched
    expect(gathered.error).toBe("plan_not_found")
    expect(written.error).toBe("plan_not_found")
    expect(existsSync(join(dir, ".matrixx", "reviews"))).toBe(false)
  })

  test("a non-kebab or escaping plan name returns invalid_plan_name", async () => {
    //#given no plan at the escaping path
    //#when a traversal-style name is requested
    const gathered = await gather("../escape")
    const written = await write("../escape")

    //#then validation rejects it before any read or write
    expect(gathered.error).toBe("invalid_plan_name")
    expect(written.error).toBe("invalid_plan_name")
    expect(existsSync(join(dir, ".matrixx", "reviews"))).toBe(false)
  })
})

describe("completion_review tool catalog registration", () => {
  function createCatalog(pluginConfig: MatrixxConfig, directory: string) {
    return createToolCatalog({
      ctx: { directory, client: {} } as unknown as MatrixxContext,
      pluginConfig,
      skillContext: {
        builtinSkills: [],
        availableSkills: [],
        browserProvider: "playwright",
        disabledSkills: new Set<string>(),
      } as unknown as SkillContext,
      availableCategories: [],
    })
  }

  test("is registered by default and removed by disabled_tools", () => {
    //#given a scratch project for catalog construction
    const catalogDir = mkdtempSync(join(tmpdir(), "completion-review-catalog-"))
    try {
      //#when the tool catalog is built with default and disabling configs
      const defaults = createCatalog({} as MatrixxConfig, catalogDir)
      const disabled = createCatalog(
        { disabled_tools: ["completion_review"] } as unknown as MatrixxConfig,
        catalogDir,
      )

      //#then completion_review is present by default and filterDisabledTools removes it on request
      expect(defaults.filteredTools["completion_review"]).toBeDefined()
      expect(disabled.filteredTools["completion_review"]).toBeUndefined()
    } finally {
      rmSync(catalogDir, { recursive: true, force: true })
    }
  })
})

function threeTaskPlanText(): string {
  return `# Fixture Three Task Plan

**Estimated Effort**: 1 session

## Work Objectives

### Core Objective
Ship the completion_review tool.

### Concrete Deliverables
- src/a.ts

### Must NOT Have (Guardrails)
- Never write into the plan file

### Test Decision
- **Automated tests**: TDD

## TODOs

- [x] 1. Implement the thing
- [x] 2. Test the thing
- [x] 3. Ship the thing

## Definition of Done

- [x] acceptance criterion 1
- [x] acceptance criterion 2
`
}

function writeLinkedRecords(
  root: string,
  planName: string,
  options: { linked?: number; stamps?: number },
): void {
  const taskDir = join(root, ".matrixx", "tasks")
  mkdirSync(taskDir, { recursive: true })
  for (let i = 1; i <= (options.linked ?? 0); i += 1) {
    const id = `T-fixture-${i}`
    writeFileSync(
      join(taskDir, `${id}.json`),
      JSON.stringify(runtimeTaskFile({ id, subject: `Fixture task ${i}`, status: "completed", planName, threadID: "ses-fixture" })),
      "utf-8",
    )
  }
  const notepadDir = join(root, ".matrixx", "notepads", planName)
  mkdirSync(notepadDir, { recursive: true })
  for (let i = 1; i <= (options.stamps ?? 0); i += 1) {
    writeFileSync(
      join(notepadDir, `task-${i}.md`),
      notepadContent({ taskId: `T-fixture-${i}`, stamped: true }),
      "utf-8",
    )
  }
}

describe("completion_review write — model dimension id validation (regression: deterministic ids)", () => {
  test("rejects a deterministic id supplied via modelDimensions with invalid_model_dimension", async () => {
    //#given a completed plan with a recorded pre-write digest
    const planAbs = join(dir, PLAN_PATH)
    writeFileSync(planAbs, completedPlanText(), "utf-8")
    writeTasksAndNotepad(dir, PLAN_NAME)
    const md5Before = md5File(planAbs)

    //#when the write is attempted with a deterministic dimension id
    const result = await write(PLAN_NAME, { modelDimensions: { "dod-coverage": 0.9 } })

    //#then the write is refused BEFORE any file or directory is created
    expect(result.error).toBe("invalid_model_dimension")
    expect(String(result.message)).toContain(
      "deterministic dimension id is computed by the tool and cannot be supplied: dod-coverage",
    )
    expect(existsSync(join(dir, ".matrixx", "reviews"))).toBe(false)
    expect(existsSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.md`))).toBe(false)
    expect(existsSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.json`))).toBe(false)
    expect(md5File(planAbs)).toBe(md5Before)
  })

  test("rejects a deterministic id supplied via modelScores with invalid_model_dimension", async () => {
    //#given a completed plan
    writeFileSync(join(dir, PLAN_PATH), completedPlanText(), "utf-8")
    writeTasksAndNotepad(dir, PLAN_NAME)

    //#when the write is attempted with a deterministic id in the alternate scores map
    const result = await write(PLAN_NAME, { modelDimensions: undefined, modelScores: { "deliverable-drift": 0.9 } })

    //#then the write is refused with the deterministic-id message
    expect(result.error).toBe("invalid_model_dimension")
    expect(String(result.message)).toContain(
      "deterministic dimension id is computed by the tool and cannot be supplied: deliverable-drift",
    )
    expect(existsSync(join(dir, ".matrixx", "reviews"))).toBe(false)
  })

  test("rejects a deterministic id supplied via rationales with invalid_model_dimension", async () => {
    //#given a completed plan
    writeFileSync(join(dir, PLAN_PATH), completedPlanText(), "utf-8")
    writeTasksAndNotepad(dir, PLAN_NAME)

    //#when a rationale is attached to a deterministic dimension
    const result = await write(PLAN_NAME, { rationales: { "test-decision-honored": "tests were written" } })

    //#then the rationale is refused for the deterministic dimension
    expect(result.error).toBe("invalid_model_dimension")
    expect(String(result.message)).toContain(
      "deterministic dimension id is computed by the tool and cannot be supplied: test-decision-honored",
    )
    expect(existsSync(join(dir, ".matrixx", "reviews"))).toBe(false)
  })

  test("rejects an unknown dimension id with invalid_model_dimension", async () => {
    //#given a completed plan
    writeFileSync(join(dir, PLAN_PATH), completedPlanText(), "utf-8")
    writeTasksAndNotepad(dir, PLAN_NAME)

    //#when the write is attempted with an id that is not in the rubric at all
    const result = await write(PLAN_NAME, { modelDimensions: { "made-up-dimension": 0.5 } })

    //#then the write is refused with the unknown-id message
    expect(result.error).toBe("invalid_model_dimension")
    expect(String(result.message)).toContain("unknown dimension id: made-up-dimension")
    expect(existsSync(join(dir, ".matrixx", "reviews"))).toBe(false)
  })
})

describe("completion_review write — zero scorable dimensions (regression: score 0.00 leak)", () => {
  test("refuses a write with no MODEL dimensions as plan_not_scorable and writes nothing", async () => {
    //#given a completed plan whose deterministic dimensions are all unmeasurable in a bare directory
    const planAbs = join(dir, PLAN_PATH)
    writeFileSync(planAbs, completedPlanText(), "utf-8")
    writeTasksAndNotepad(dir, PLAN_NAME)
    const md5Before = md5File(planAbs)

    //#when the write is attempted with an EMPTY modelDimensions map
    const empty = await write(PLAN_NAME, { modelDimensions: {} })
    //#and when the write is attempted with no model dimensions at all
    const omitted = await write(PLAN_NAME, { modelDimensions: undefined })

    //#then both refuse as plan_not_scorable with the scored-weight-zero message
    for (const result of [empty, omitted]) {
      expect(result.error).toBe("plan_not_scorable")
      expect(String(result.message)).toContain("no dimension could be scored")
      expect(String(result.message)).toContain("scored weight is 0 of 1.00")
    }
    //#and no report, sidecar or reviews directory exists, and the plan is untouched
    expect(existsSync(join(dir, ".matrixx", "reviews"))).toBe(false)
    expect(existsSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.md`))).toBe(false)
    expect(existsSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.json`))).toBe(false)
    expect(md5File(planAbs)).toBe(md5Before)
  })
})

describe("completion_review write — gate state consistency (regression: sidecar vs admission)", () => {
  test("the written sidecar gate matches the write payload's admission decision", async () => {
    //#given a COMPLETE 3-task plan backed by only 2 terminal records (1 linked task, 1 stamp)
    writeFileSync(join(dir, PLAN_PATH), threeTaskPlanText(), "utf-8")
    writeLinkedRecords(dir, PLAN_NAME, { linked: 1, stamps: 1 })

    //#when the write action runs with the panel's MODEL dimensions
    const result = await write(PLAN_NAME)

    //#then the admission decision is a recorded disagreement, not a legacy 'agree'
    expect(result.error).toBeUndefined()
    expect(result.ok).toBe(true)
    const admission = result.admission as {
      outcome: string
      gateState: string
      gateEvidence: string
      corroborationCount: number
    }
    expect(admission.outcome).toBe("admitted")
    expect(admission.gateState).toBe("disagree")
    expect(admission.gateEvidence).toBe("corroborated")
    expect(admission.corroborationCount).toBe(2)

    //#then the sidecar's gate is derived from the SAME canonical decision
    const sidecar = JSON.parse(readFileSync(join(dir, ".matrixx", "reviews", `${PLAN_NAME}.json`), "utf-8")) as {
      gate: { state: string; evidence: string; corroborationCount: number; detail: string }
    }
    expect(sidecar.gate.state).toBe(admission.gateState)
    expect(sidecar.gate.evidence).toBe(admission.gateEvidence)
    expect(sidecar.gate.corroborationCount).toBe(admission.corroborationCount)
    //#and the legacy 'N of 2 independent signals' wording is gone from the detail
    expect(sidecar.gate.detail).not.toContain("of 2 independent signals")
    expect(sidecar.gate.detail).toContain("2 independent terminal records do not account for 3 declared tasks")
  })
})
