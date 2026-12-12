/// <reference types="bun-types" />

/**
 * Compact builtin skills table contract: names complete, one short trigger per
 * row, and a `Skill | Trigger` header. Expectations derive from the hydrated
 * fixture's `builtin` array, never from a second `createBuiltinSkills()` call.
 */
import { describe, expect, it } from "bun:test"
import { buildCategorySkillsDelegationGuide } from "../../../src/agents/shared/dynamic-agent-prompt-builder"
import { buildSkillsFixture } from "./skills-section-fixture"

const ROW = /^\| `([^`]+)` \|(.*)\|$/

interface RenderedRow {
  name: string
  cell: string
}

function builtinRowsOf(section: string, names: Set<string>): RenderedRow[] {
  const rows: RenderedRow[] = []
  for (const line of section.split("\n")) {
    const match = ROW.exec(line)
    if (!match) continue
    const name = match[1] as string
    if (!names.has(name)) continue
    rows.push({ name, cell: (match[2] ?? "").trim() })
  }
  return rows
}

const wordCount = (value: string): number => value.split(/\s+/).filter(Boolean).length

describe("compact builtin skills table", () => {
  it("renders every builtin skill exactly once with a short trigger", () => {
    //#given: the hydrated fixture and its builtin names
    const { categories, skills, builtin } = buildSkillsFixture()
    const builtinNames = new Set(builtin.map((s) => s.name))

    //#when: the delegation guide renders
    const section = buildCategorySkillsDelegationGuide(categories, skills, true)

    //#then: no name is lost and no row is duplicated
    for (const skill of builtin) {
      expect(section).toContain(`\`${skill.name}\``)
    }
    const rows = builtinRowsOf(section, builtinNames)
    expect(rows.length).toBe(builtin.length)
    expect(rows.map((r) => r.name).sort()).toEqual(builtin.map((s) => s.name).sort())

    //#then: each trigger cell is a non-empty phrase of at most 8 words
    for (const row of rows) {
      expect(row.cell.length).toBeGreaterThan(0)
      expect(wordCount(row.cell)).toBeLessThanOrEqual(8)
    }
  })

  it("labels the builtin table with a trigger column", () => {
    //#given: the hydrated fixture
    const { categories, skills } = buildSkillsFixture()

    //#when: the delegation guide renders
    const section = buildCategorySkillsDelegationGuide(categories, skills, true)

    //#then: the builtin header advertises triggers, not expertise descriptions
    expect(section).toContain("| Skill | Trigger |")
    expect(section).not.toContain("| Skill | Expertise Domain |")
  })
})
