/// <reference types="bun-types" />

/**
 * Contract for the hand-authored trigger map that replaces 120-char skill
 * descriptions in agent prompts. Keys are validated BY NAME ONLY: the map is
 * static, so per-session disabled-skill filtering does not affect validity.
 */
import { describe, expect, it } from "bun:test"
import { createBuiltinSkills } from "../../../src/skills"
import { SKILL_TRIGGERS, triggerFor } from "../../../src/agents/shared/skill-triggers"

const wordCount = (value: string): number => value.split(/\s+/).filter(Boolean).length

describe("SKILL_TRIGGERS", () => {
  it("covers exactly the builtin skill names with 3-6 word triggers", () => {
    //#given: the builtin skill names produced by the live loader
    const builtinNames = new Set(createBuiltinSkills().map((skill) => skill.name))

    //#when: the trigger map is inspected
    const keys = Object.keys(SKILL_TRIGGERS)

    //#then: every key is a real skill name (no typos, no retired skills)
    for (const key of keys) {
      expect(builtinNames.has(key), `unknown skill name in SKILL_TRIGGERS: ${key}`).toBe(true)
    }

    //#then: every value is a routing phrase short enough for a table cell
    for (const [key, value] of Object.entries(SKILL_TRIGGERS)) {
      expect(wordCount(value), `${key} trigger must be 3-6 words`).toBeGreaterThanOrEqual(3)
      expect(wordCount(value), `${key} trigger must be 3-6 words`).toBeLessThanOrEqual(6)
    }
  })

  it("covers every builtin skill", () => {
    //#given: the builtin skill names
    const builtinNames = createBuiltinSkills().map((skill) => skill.name)

    //#when: each name is looked up in the map
    const missing = builtinNames.filter((name) => !Object.hasOwn(SKILL_TRIGGERS, name))

    //#then: nothing is left to fall back to a truncated description
    expect(missing).toEqual([])
  })
})

describe("triggerFor", () => {
  it("prefers the hand-authored map", () => {
    //#given: a name present in the map
    //#when: a trigger is resolved
    const trigger = triggerFor("playwright", "Use when automating browsers. Ignored fallback.")

    //#then: the map value wins
    expect(trigger).toBe(SKILL_TRIGGERS.playwright)
  })

  it("falls back to the first description clause", () => {
    //#given: an unknown skill name and a two-clause description
    //#when: a trigger is resolved
    const trigger = triggerFor("nonexistent", "First clause. Second clause.")

    //#then: only the first clause survives
    expect(trigger).toBe("First clause.")
  })

  it("caps a long fallback description at eight words", () => {
    //#given: an unknown skill name and a twelve-word description
    const description = "one two three four five six seven eight nine ten eleven twelve"

    //#when: a trigger is resolved
    const trigger = triggerFor("nonexistent", description)

    //#then: the fallback stays inside the table cell budget
    expect(wordCount(trigger)).toBeLessThanOrEqual(8)
  })
})
