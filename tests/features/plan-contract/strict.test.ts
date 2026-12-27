/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { validatePlanContractStrict } from "../../../src/features/plan-contract"

const FIXTURE = readFileSync(
  new URL("../../fixtures/plan-contract/conformant-plan.md", import.meta.url),
  "utf8",
)

const GLOBAL_CONSTRAINTS_BLOCK =
  "## Global Constraints\n\nPlan-wide rules that hold for every task.\n\n"
const REVIEW_FOCUS_BLOCK =
  "## Review Focus\n\nWhat the per-task gate and final review must verify.\n\n"

describe("validatePlanContractStrict", () => {
  test("accepts the conformant fixture", () => {
    //#given the conformant fixture
    //#when validated strictly
    const result = validatePlanContractStrict(FIXTURE)

    //#then there are no errors
    expect(result.ok).toBe(true)
    expect(result.errors).toEqual([])
  })

  test("reports a missing canonical section", () => {
    //#given content missing the Work Objectives section
    const content = FIXTURE.replace("## Work Objectives\n", "")

    //#when validated strictly
    const result = validatePlanContractStrict(content)

    //#then missing_section is a fatal error
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.code === "missing_section" && e.message.includes("Work Objectives"))).toBe(true)
  })

  test("reports canonical sections that are out of order", () => {
    //#given content with Context before TL;DR
    const content = FIXTURE.replace(
      "## TL;DR\n\nA short summary of the plan.\n\n## Context\n\nEverything the executor needs to understand the work.",
      "## Context\n\nEverything the executor needs to understand the work.\n\n## TL;DR\n\nA short summary of the plan.",
    )

    //#when validated strictly
    const result = validatePlanContractStrict(content)

    //#then section_out_of_order is a fatal error
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.code === "section_out_of_order")).toBe(true)
  })

  test("reports missing Global Constraints", () => {
    //#given content whose Global Constraints block is removed
    const content = FIXTURE.replace(GLOBAL_CONSTRAINTS_BLOCK, "")

    //#when validated strictly
    const result = validatePlanContractStrict(content)

    //#then the missing section is an error
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.code === "missing_section" && e.message.includes("Global Constraints"))).toBe(true)
  })

  test("reports empty Global Constraints", () => {
    //#given content whose Global Constraints section has no body
    const content = FIXTURE.replace(GLOBAL_CONSTRAINTS_BLOCK, "## Global Constraints\n\n")

    //#when validated strictly
    const result = validatePlanContractStrict(content)

    //#then the empty section is an error
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.code === "empty_section" && e.message.includes("Global Constraints"))).toBe(true)
  })

  test("reports missing Review Focus", () => {
    //#given content whose Review Focus block is removed
    const content = FIXTURE.replace(REVIEW_FOCUS_BLOCK, "")

    //#when validated strictly
    const result = validatePlanContractStrict(content)

    //#then the missing section is an error
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.code === "missing_section" && e.message.includes("Review Focus"))).toBe(true)
  })

  test("reports empty Review Focus", () => {
    //#given content whose Review Focus section has no body
    const content = FIXTURE.replace(REVIEW_FOCUS_BLOCK, "## Review Focus\n\n")

    //#when validated strictly
    const result = validatePlanContractStrict(content)

    //#then the empty section is an error
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.code === "empty_section" && e.message.includes("Review Focus"))).toBe(true)
  })

  test("reports a numbered task missing a required subfield", () => {
    //#given the fixture with a required label removed
    const content = FIXTURE.replace("  **What to do**:", "")

    //#when validated strictly
    const result = validatePlanContractStrict(content)

    //#then missing_subfield names the task and label
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.code === "missing_subfield" && e.message.includes("What to do"))).toBe(true)
  })

  test("allows absent optional subfields", () => {
    //#given the fixture with both optional labels removed
    const content = FIXTURE.replace("  **Must NOT do**:\n", "").replace("  **Parallelization**:", "")

    //#when validated strictly
    const result = validatePlanContractStrict(content)

    //#then no missing_subfield error names an optional label
    expect(result.ok).toBe(true)
    expect(result.errors.some((e) => e.message.includes("Must NOT do"))).toBe(false)
    expect(result.errors.some((e) => e.message.includes("Parallelization"))).toBe(false)
  })

  test("reports zero numbered tasks", () => {
    //#given content with no numbered task
    const content = FIXTURE.replace("- [ ] 1. Implement the feature", "- [ ] Implement the feature")

    //#when validated strictly
    const result = validatePlanContractStrict(content)

    //#then no_numbered_tasks is an error
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.code === "no_numbered_tasks")).toBe(true)
  })

  test("reports content over the size cap", () => {
    //#given conformant content and a cap it exceeds
    //#when validated strictly with that cap
    const result = validatePlanContractStrict(FIXTURE, 100)

    //#then the size cap is a fatal error
    expect(result.ok).toBe(false)
    expect(result.errors.some((e) => e.code === "plan_too_large")).toBe(true)
  })
})
