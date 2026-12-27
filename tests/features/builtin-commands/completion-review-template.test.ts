/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"

import { buildBuiltinCommandEntries } from "../../../src/features/builtin-commands/commands.transform"
import { COMPLETION_REVIEW_TEMPLATE } from "../../../src/features/builtin-commands/templates/completion-review"
import { RUBRIC_DIMENSIONS } from "../../../src/features/completion-review/rubric-dimensions"

const REPO_ROOT = resolve(import.meta.dir, "../../..")
const MODEL_IDS = RUBRIC_DIMENSIONS.filter((dimension) => dimension.kind === "MODEL").map(
  (dimension) => dimension.id,
)
const DETERMINISTIC_IDS = RUBRIC_DIMENSIONS.filter(
  (dimension) => dimension.kind === "DETERMINISTIC",
).map((dimension) => dimension.id)
const REMOVED_TS_FN_NAMES = [
  "gatherCompletionReviewInputs",
  "evaluateAdmission",
  "evaluateReview",
  "buildReviewDirCommand",
  "writeReviewReport",
  "detectMissingModelSections",
  "scoreRubric",
]

describe("/completion-review command template", () => {
  test("is registered as a builtin command", () => {
    //#given the builtin command registry
    //#when it is loaded
    const commands = buildBuiltinCommandEntries()

    //#then /completion-review is present
    expect(commands["completion-review"]).toBeDefined()
    expect(commands["completion-review"]?.name).toBe("completion-review")
  })

  test("can be disabled by name", () => {
    //#given the builtin command registry
    //#when completion-review is in the disabled list
    const commands = buildBuiltinCommandEntries(["completion-review"])

    //#then it is absent
    expect(commands["completion-review"]).toBeUndefined()
  })

  test("takes an explicit plan argument", () => {
    //#given the command definition source
    const source = readFileSync(join(REPO_ROOT, "src/features/builtin-commands/commands.ts"), "utf8")
    const entry = source.slice(source.indexOf('"completion-review": {'))

    //#when its argument hint is read
    //#then the plan name is the argument, and it is not optional
    expect(entry).toContain('argumentHint: "<plan-name>"')
  })

  test("states in TEXT that this is the ONLY trigger", () => {
    //#given the template text
    //#when the triggering section is read
    //#then it names the prohibition on every automatic path
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/ONLY trigger/i)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/no hook/i)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/session\.idle/)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/progress\.isComplete/)
  })

  test("errors clearly and stops when plan_list returns no match", () => {
    //#given the template text
    //#when the resolution step is read
    //#then it names the silent-skip failure and forbids proceeding on an empty resolution
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/plan_list/)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/returned no match/i)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/never proceed on an empty or partial resolution/i)
  })

  test("is a thin runner that calls exposed tools in order", () => {
    //#given the template text
    //#when its steps are read
    //#then the tool sequence is plan_list -> plan_tasks -> plan_read -> gather -> panel -> write
    const template = COMPLETION_REVIEW_TEMPLATE
    expect(template).toMatch(/plan_list/)
    expect(template).toMatch(/plan_tasks/)
    expect(template).toMatch(/plan_read/)
    expect(template).toMatch(/completion_review/)
    expect(template).toMatch(/action: "gather"/)
    expect(template).toMatch(/action: "write"/)
    expect(template).toMatch(/planName/)
    expect(template).toMatch(/modelDimensions/)
    expect(template).toMatch(/generatedAt/)

    const markers = [
      "plan_list",
      "plan_tasks",
      "plan_read",
      'action: "gather"',
      "merovingian",
      'action: "write"',
    ]
    const positions = markers.map((marker) => template.indexOf(marker))
    expect(positions.every((position) => position >= 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
  })

  test("delegates MODEL dimensions to the review-work panel with merovingian seats", () => {
    //#given the template text
    //#when the panel step is read
    //#then it names the review-work panel, merovingian seats #1 and #3, and MODEL dimensions 2,3,4,6,8
    const template = COMPLETION_REVIEW_TEMPLATE
    expect(template).toMatch(/review-work/i)
    expect(template).toMatch(/merovingian/)
    expect(template).toMatch(/Seats #1 Goal Verifier/)
    expect(template).toMatch(/#3 Code Reviewer/)
    expect(template).toMatch(/MODEL dimensions 2, 3, 4, 6 and 8/)
  })

  test("references the verdict schema and embeds its MODEL dimension contract", () => {
    //#given the template text and the rubric MODEL list
    const template = COMPLETION_REVIEW_TEMPLATE

    //#when the verdict schema section is read
    //#then it names verdict-schema.ts, its MODEL dimensions + rationales + admission echo
    expect(template).toMatch(/verdict schema/i)
    expect(template).toMatch(/verdict-schema/)
    expect(template).toMatch(/admission echo/)
    for (const id of MODEL_IDS) expect(template).toContain(id)
    for (const id of DETERMINISTIC_IDS) expect(template).not.toContain(id)
  })

  test("admits on a conjunction and never on isComplete alone", () => {
    //#given the template text
    //#when the admission step is read
    //#then both clauses of the conjunction are stated
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/isComplete === true/)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/needsTriage === false/)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/never on `isComplete` alone/i)
  })

  test("embeds the gate's own honesty notice, so the warning cannot drift from the code", () => {
    //#given the exported heuristic warning
    const template = COMPLETION_REVIEW_TEMPLATE

    //#when the template is read
    //#then it carries the same text the gate module exports
    expect(template).toContain("HEURISTIC")
    expect(template).toMatch(/BOTH directions/)
  })

  test("proceeds and records a disagreement instead of picking a winner", () => {
    //#given the template text
    //#when the disagreement step is read
    //#then it mandates PROCEED and the gateDisagreement field
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/gateDisagreement/)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/never silently pick a winner/i)
  })

  test("treats structural absence as its own state", () => {
    //#given the template text
    //#when the unavailable step is read
    //#then it forbids emitting a disagreement in the absent-corroboration case
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/gateEvidence: "unavailable"/)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/MUST NOT emit a `gateDisagreement`/)
  })

  test("contains no template-level TypeScript evaluation functions", () => {
    //#given the template text
    //#when scanned for the removed TS pipeline function names
    //#then execution happens inside the exposed tool, never in template prose
    for (const name of REMOVED_TS_FN_NAMES) {
      expect(COMPLETION_REVIEW_TEMPLATE).not.toContain(name)
    }
  })

  test("unfinished plans do nothing: no report file, no agent invocation", () => {
    //#given the template text
    //#when the unfinished-plan constraint is read
    //#then it forbids both report creation and agent invocation
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/unfinished plan, create NO report file and invoke NO agent/i)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/not scorable yet/i)
  })

  test("forbids writing into the plan file and blocking on a low score", () => {
    //#given the template text
    //#when its constraints are read
    //#then both prohibitions are present in text
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/Never write the report into the plan file/)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/advisory/i)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/four required parts/i)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/`unscorable` is never rendered as 0/)
  })

  test("reports the report path returned by the completion_review write result", () => {
    //#given the template text
    //#when the reporting step is read
    //#then the write result's reportPath and sidecarPath are returned to the user
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/reportPath/)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/sidecarPath/)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/Report the path back to the user/)
    expect(COMPLETION_REVIEW_TEMPLATE).toMatch(/completion_review` action `write` result/)
  })
})
