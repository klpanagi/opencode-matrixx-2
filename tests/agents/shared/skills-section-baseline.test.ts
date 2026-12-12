/// <reference types="bun-types" />

/**
 * Characterization baseline for the skills section rendered into agent prompts.
 *
 * Guards the perf-opt Item 1 work: the section is ~11.7k chars in production and
 * must shrink to <=5,000 without losing a single skill name. This suite records
 * the pre-compaction shape so a shrinking change cannot silently drop rows. The legacy
 * table is requested explicitly so the baseline does not drift with the compact
 * default.
 */
import { describe, expect, it } from "bun:test"
import { buildCategorySkillsDelegationGuide } from "../../../src/agents/shared/dynamic-agent-prompt-builder"
import { buildSkillsFixture } from "./skills-section-fixture"

const BUILTIN_HEADER = "#### Available Skills (Domain Expertise Injection)"
const SKILLS_TABLE_HEADER = "| Skill | Expertise Domain |\n|-------|------------------|"
const CATEGORY_TABLE_HEADER = "| Category | Domain / Best For |\n|----------|-------------------|"

describe("skills section baseline (hydrated fixture)", () => {
  it("renders a hydrated builtin table above the 10k-char baseline", () => {
    //#given: the real builtin skills hydrated exactly like production
    const { categories, skills, builtin } = buildSkillsFixture()

    //#when: the delegation guide renders the builtin-only branch
    const section = buildCategorySkillsDelegationGuide(categories, skills, false)

    //#then: the fixture is hydrated (raw stubs render ~4,005 chars and would
    // pass a naive size gate vacuously), so the baseline stays above 10k
    expect(
      section.length,
      "fixture not hydrated: build AvailableSkill[] via buildAvailableSkills (raw stubs render ~4,005 chars)"
    ).toBeGreaterThan(10_000)
    expect(builtin.length).toBeGreaterThan(0)
  })

  it("renders exactly one builtin row per builtin skill", () => {
    //#given: the hydrated fixture
    const { categories, skills, builtin } = buildSkillsFixture()

    //#when: the guide renders
    const section = buildCategorySkillsDelegationGuide(categories, skills, false)

    //#then: every builtin skill has one row and none are lost
    const rows = section
      .split("\n")
      .filter((line) => line.startsWith("| `"))
      .filter((line) => !line.includes("| Category |"))
    const builtinRows = rows.slice(categories.length)
    expect(builtinRows.length).toBe(builtin.length)
  })

  it("records the measured sub-part decomposition as informational sizes", () => {
    //#given: the hydrated fixture
    const { categories, skills } = buildSkillsFixture()

    //#when: the guide renders
    const section = buildCategorySkillsDelegationGuide(categories, skills, false)

    //#then: sub-parts stay in the same ballpark as the measured decomposition
    // (header 111, categories 1,186, skills table 10,446 chars). The tolerance
    // absorbs category-description drift; these are informational, not gates.
    const skillsTable = section.split(SKILLS_TABLE_HEADER)[1]?.split("\n\n")[0] ?? ""
    const categoryTable = section.split(CATEGORY_TABLE_HEADER)[1]?.split("\n\n")[0] ?? ""
    expect(section.indexOf(BUILTIN_HEADER)).toBeGreaterThan(-1)
    expect(skillsTable.length).toBeGreaterThan(9_000)
    expect(categoryTable.length).toBeGreaterThan(500)
  })
})
