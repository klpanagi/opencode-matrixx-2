import { describe, expect, test } from "bun:test"
import { tddEnforcerSkill } from "../../src/skills/builtin/core/tdd-enforcer"
import { systematicDebuggingSkill } from "../../src/skills/builtin/core/systematic-debugging"
import { bugFixingSkill } from "../../src/skills/builtin/core/bug-fixing"
import { bugHuntingSkill } from "../../src/skills/builtin/core/bug-hunting"
import { softwareDevSkill } from "../../src/skills/builtin/core/software-dev"

const CANONICAL_CYCLE = "RED → GREEN → SURFACE → REFACTOR → REGRESSION"

describe("TDD vocabulary — tdd-enforcer is the single owner", () => {
  test("tdd-enforcer template states the canonical 5-stage cycle", () => {
    //#given the tdd-enforcer skill template
    const template = tddEnforcerSkill.template

    //#when scanned for the canonical cycle
    //#then the exact arrow sequence is present
    expect(template).toContain(CANONICAL_CYCLE)
  })

  test("tdd-enforcer defines the meaning of every stage", () => {
    //#given the tdd-enforcer skill template
    const template = tddEnforcerSkill.template

    //#when scanned for each stage meaning
    //#then every stage carries its canonical definition
    expect(template).toMatch(/RED[\s\S]*write the failing test first/i)
    expect(template).toMatch(/GREEN[\s\S]*minimum code/i)
    expect(template).toMatch(/SURFACE[\s\S]*strengthen the test/i)
    expect(template).toMatch(/SURFACE[\s\S]*real behavior/i)
    expect(template).toMatch(/SURFACE[\s\S]*edge cases/i)
    expect(template).toMatch(/SURFACE[\s\S]*spec is what you meant/i)
    expect(template).toMatch(/REFACTOR[\s\S]*clean up/i)
    expect(template).toMatch(/REFACTOR[\s\S]*tests green/i)
    expect(template).toMatch(/REGRESSION[\s\S]*re-run the full suite/i)
    expect(template).toMatch(/REGRESSION[\s\S]*nothing else broke/i)
  })

  test("tdd-enforcer documents RED-GREEN-REFACTOR as a legacy alias", () => {
    //#given the tdd-enforcer skill template
    const template = tddEnforcerSkill.template

    //#when scanned for the legacy alias note
    //#then the old 3-stage wording is mapped to the 5-stage cycle
    expect(template).toMatch(/legacy alias/i)
    expect(template).toContain("RED-GREEN-REFACTOR")
    expect(template).toContain(CANONICAL_CYCLE)
  })

  test("tdd-enforcer keeps header conventions and the tests/ mirror rule", () => {
    //#given the tdd-enforcer skill template
    const template = tddEnforcerSkill.template

    //#when scanned for project test conventions
    //#then header markers, BDD markers, and tests/ mirror placement remain
    expect(template).toContain('/// <reference types="bun-types" />')
    expect(template).toContain("//#given")
    expect(template).toContain("//#when")
    expect(template).toContain("//#then")
    expect(template).toMatch(/Tests mirror the `src\/` path under the top-level `tests\/` directory/)
    expect(template).toContain("NEVER write")
  })
})

describe("TDD vocabulary — aligned skills", () => {
  test("systematic-debugging maps REPRODUCE→RED, fix→GREEN, cleanup→REFACTOR", () => {
    //#given the systematic-debugging skill template
    const template = systematicDebuggingSkill.template

    //#when scanned for the canonical stage mapping
    //#then each debugging phase maps to its canonical tdd-enforcer stage
    expect(template).toContain("REPRODUCE → RED")
    expect(template).toContain("Fix → GREEN")
    expect(template).toContain("Cleanup → REFACTOR")
    expect(template).toContain("Full suite → REGRESSION")
    expect(template).toContain("tdd-enforcer")
  })

  test("bug-fixing references the tdd-enforcer vocabulary without a divergent cycle", () => {
    //#given the bug-fixing skill template
    const template = bugFixingSkill.template

    //#when scanned for the TDD vocabulary owner
    //#then tdd-enforcer is referenced and no old cycle wording remains
    expect(template).toContain("tdd-enforcer")
    expect(template).not.toContain("RED-GREEN-REFACTOR")
    expect(template).not.toContain("RED → GREEN → REFACTOR")
  })

  test("bug-hunting references the tdd-enforcer vocabulary without a divergent cycle", () => {
    //#given the bug-hunting skill template
    const template = bugHuntingSkill.template

    //#when scanned for the TDD vocabulary owner
    //#then tdd-enforcer is referenced and no old cycle wording remains
    expect(template).toContain("tdd-enforcer")
    expect(template).not.toContain("RED-GREEN-REFACTOR")
    expect(template).not.toContain("RED → GREEN → REFACTOR")
  })

  test("software-dev execute stage references tdd-enforcer without duplicating the cycle", () => {
    //#given the software-dev skill template
    const template = softwareDevSkill.template

    //#when scanned for execute-stage TDD guidance
    //#then tdd-enforcer is referenced and the old 3-stage wording is gone
    expect(template).toContain("tdd-enforcer")
    expect(template).not.toContain("RED-GREEN-REFACTOR")
    expect(template).not.toContain("RED → GREEN → REFACTOR")
    expect(template).not.toContain(CANONICAL_CYCLE)
  })
})
