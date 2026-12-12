/// <reference types="bun-types" />

/**
 * Guards that the compact table change stays inside the builtin rows:
 * the user-installed block must stay byte-identical, both rendering branches
 * must use compact rows, and upstream descriptions must stay hydrated.
 */
import { describe, expect, it } from "bun:test"
import {
  type AvailableSkill,
  buildCategorySkillsDelegationGuide,
  formatCustomSkillsBlock,
} from "../../../src/agents/shared/dynamic-agent-prompt-builder"
import { buildSkillsFixture } from "./skills-section-fixture"

const CUSTOM_ROW = /^\| `([^`]+)` \|(.*)\|$/

const wordCount = (value: string): number => value.split(/\s+/).filter(Boolean).length

function builtinRowsOf(section: string, names: Set<string>): Array<{ name: string; cell: string }> {
  const rows: Array<{ name: string; cell: string }> = []
  for (const line of section.split("\n")) {
    const match = CUSTOM_ROW.exec(line)
    if (!match) continue
    const name = match[1] as string
    if (!names.has(name)) continue
    rows.push({ name, cell: (match[2] ?? "").trim() })
  }
  return rows
}

describe("formatCustomSkillsBlock golden", () => {
  it("renders the user-installed block byte-identically", () => {
    //#given: a fixed three-skill custom fixture captured before the compact edit
    const customSkills: AvailableSkill[] = [
      { name: "react-19", description: "React 19 patterns", location: "user" },
      { name: "tailwind-4", description: "Tailwind CSS v4 utilities", location: "user" },
      { name: "our-design-system", description: "Internal design system", location: "project" },
    ]
    const customRows = [
      "| `react-19` | React 19 patterns | user |",
      "| `tailwind-4` | Tailwind CSS v4 utilities | user |",
      "| `our-design-system` | Internal design system | project |",
    ]
    const golden = [
      "#### User-Installed Skills (HIGH PRIORITY)",
      "",
      "**The user has installed these custom skills. They MUST be evaluated for EVERY delegation.**",
      "Subagents are STATELESS — they lose all custom knowledge unless you pass these skills via `load_skills`.",
      "",
      "| Skill | Expertise Domain | Source |",
      "|-------|------------------|--------|",
      "| `react-19` | React 19 patterns | user |",
      "| `tailwind-4` | Tailwind CSS v4 utilities | user |",
      "| `our-design-system` | Internal design system | project |",
      "",
      '> **CRITICAL**: Ignoring user-installed skills when they match the task domain is a failure.',
      '> The user installed "react-19", "tailwind-4", "our-design-system" for a reason — USE THEM when the task overlaps with their domain.',
    ].join("\n")

    //#when: the block renders
    const block = formatCustomSkillsBlock(customRows, customSkills)

    //#then: it is character-for-character unchanged
    expect(block).toBe(golden)
  })
})

describe("compact table branch coverage", () => {
  it("keeps compact builtin rows when custom skills are present", () => {
    //#given: builtin skills plus one user-installed skill
    const { categories, skills, builtin } = buildSkillsFixture()
    const custom: AvailableSkill = {
      name: "team-style",
      description: "Team conventions for reviews",
      location: "user",
    }

    //#when: the mixed branch renders
    const section = buildCategorySkillsDelegationGuide(categories, [...skills, custom], true)

    //#then: builtin rows are compact and the custom block is untouched
    expect(section).toContain("#### Built-in Skills")
    expect(section).toContain("| Skill | Trigger |")
    expect(section).toContain("| Skill | Expertise Domain | Source |")
    const rows = builtinRowsOf(section, new Set(builtin.map((skill) => skill.name)))
    expect(rows.length).toBe(builtin.length)
    for (const row of rows) {
      expect(wordCount(row.cell)).toBeLessThanOrEqual(8)
    }
  })

  it("uses compact builtin rows in the builtin-only branch", () => {
    //#given: only builtin skills
    const { categories, skills, builtin } = buildSkillsFixture()

    //#when: the builtin-only branch renders
    const section = buildCategorySkillsDelegationGuide(categories, skills, true)

    //#then: the domain-expertise branch carries the compact table
    expect(section).toContain("#### Available Skills (Domain Expertise Injection)")
    expect(section).toContain("| Skill | Trigger |")
    expect(section).not.toContain("| Skill | Expertise Domain |")
    const rows = builtinRowsOf(section, new Set(builtin.map((skill) => skill.name)))
    expect(rows.length).toBe(builtin.length)
  })

  it("omits the compact footer when no builtin rows exist", () => {
    //#given: categories without any skills
    const { categories } = buildSkillsFixture()

    //#when: the builtin-only branch renders with an empty table
    const section = buildCategorySkillsDelegationGuide(categories, [], true)

    //#then: the prose footer never appears as a stray pseudo-row
    expect(section).not.toContain("Call skill(name) for full detail")
  })

  it("still receives hydrated descriptions upstream", () => {
    //#given: the hydrated fixture
    const { skills } = buildSkillsFixture()

    //#when: descriptions are inspected
    const lengths = skills.map((skill) => skill.description.length)

    //#then: compaction happens at render time, not by starving the source
    expect(lengths.every((length) => length > 100)).toBe(true)
  })
})
