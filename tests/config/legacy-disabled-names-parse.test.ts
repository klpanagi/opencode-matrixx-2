/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { parseConfigPartially } from "../../src/plugin-config"
import {
  migrateCommandNames,
  migrateRetiredNames,
  migrateSkillNames,
} from "../../src/shared/migration/retired-names"

describe("legacy disabled skills and commands still load", () => {
  test("retired names migrate out of disabled_skills and disabled_commands through parseConfigPartially", () => {
    //#given a config with retired plus surviving disabled names
    const raw = {
      disabled_skills: ["security-review", "playwright"],
      disabled_commands: ["quality-assurance", "quality-audit"],
    }

    //#when the production partial-parse path loads it
    const result = parseConfigPartially(raw)

    //#then the retired names are stripped and the surviving names remain
    expect(result?.disabled_skills).toEqual(["playwright"])
    expect(result?.disabled_commands).toEqual(["quality-audit"])
  })

  test("migrating is idempotent across repeated parseConfigPartially passes", () => {
    //#given the migrated result of a legacy config
    const once = parseConfigPartially({
      disabled_skills: ["security-review", "playwright"],
      disabled_commands: ["quality-assurance", "quality-audit"],
    })
    if (!once) throw new Error("expected partial config")

    //#when the first output is fed back through parseConfigPartially
    const twice = parseConfigPartially({ ...once })

    //#then the effective lists are a fixed point with the retired names gone
    expect(once.disabled_skills).toEqual(["playwright"])
    expect(once.disabled_commands).toEqual(["quality-audit"])
    expect(twice?.disabled_skills).toEqual(["playwright"])
    expect(twice?.disabled_commands).toEqual(["quality-audit"])
    expect(twice?.disabled_skills).not.toContain("security-review")
    expect(twice?.disabled_commands).not.toContain("quality-assurance")
  })

  test("migrateRetiredNames reports migrated, changed, and removed", () => {
    //#given a list containing a retired name and a survivor
    const retired = { "security-review": null }

    //#when migrating
    const result = migrateRetiredNames(["security-review", "playwright"], retired)

    //#then the retired entry is removed and the survivor preserved
    expect(result.migrated).toEqual(["playwright"])
    expect(result.removed).toEqual(["security-review"])
    expect(result.changed).toBe(true)
  })

  test("migrateSkillNames and migrateCommandNames are idempotent fixed points", () => {
    //#given lists without retired names
    //#when each helper runs on its own migrated output
    const skills = migrateSkillNames(["playwright"])
    const commands = migrateCommandNames(["quality-audit"])

    //#then nothing changes
    expect(skills).toEqual({ migrated: ["playwright"], changed: false, removed: [] })
    expect(commands).toEqual({ migrated: ["quality-audit"], changed: false, removed: [] })
  })

  test("an unknown disabled_skills name still invalidates the section", () => {
    //#given a valid sibling section and an unknown skill name
    const raw = {
      agents: { oracle: { model: "openai/gpt-5.2" } },
      disabled_skills: ["playwright", "not-a-real-skill"],
    }

    //#when the production partial-parse path loads it
    const result = parseConfigPartially(raw)

    //#then the unknown name is not silently dropped — the section is skipped
    expect(result?.agents?.oracle?.model).toBe("openai/gpt-5.2")
    expect(result?.disabled_skills).toBeUndefined()
  })

  test("an unknown disabled_commands name still invalidates the section", () => {
    //#given a valid sibling section and an unknown command name
    const raw = {
      agents: { oracle: { model: "openai/gpt-5.2" } },
      disabled_commands: ["quality-audit", "not-a-real-command"],
    }

    //#when the production partial-parse path loads it
    const result = parseConfigPartially(raw)

    //#then the unknown name is not silently dropped — the section is skipped
    expect(result?.agents?.oracle?.model).toBe("openai/gpt-5.2")
    expect(result?.disabled_commands).toBeUndefined()
  })

  test("a non-string disabled_skills entry is not silently dropped", () => {
    //#given a valid sibling section and a mixed disabled_skills array
    const raw = {
      agents: { oracle: { model: "openai/gpt-5.2" } },
      disabled_skills: ["security-review", 42],
    }

    //#when the production partial-parse path loads it
    const result = parseConfigPartially(raw)

    //#then the invalid section is skipped without silently dropping 42
    expect(result?.agents?.oracle?.model).toBe("openai/gpt-5.2")
    expect(result?.disabled_skills).toBeUndefined()
  })

  test("prototype keys in disabled_skills are not treated as retired inherited names", () => {
    //#given prototype-named entries
    const names = ["constructor", "__proto__"]

    //#when migration runs directly
    const migrated = migrateSkillNames(names)

    //#then they fall through unchanged with no removal or rename
    expect(migrated).toEqual({ migrated: ["constructor", "__proto__"], changed: false, removed: [] })
  })

  test("a prototype-named disabled_skills entry is rejected as unknown, not migrated away", () => {
    //#given a valid sibling section and constructor in disabled_skills
    const raw = {
      agents: { oracle: { model: "openai/gpt-5.2" } },
      disabled_skills: ["constructor"],
    }

    //#when the production partial-parse path loads it
    const result = parseConfigPartially(raw)

    //#then the section is treated as invalid rather than silently renamed or removed
    expect(result?.agents?.oracle?.model).toBe("openai/gpt-5.2")
    expect(result?.disabled_skills).toBeUndefined()
  })
})
