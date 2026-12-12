/// <reference types="bun-types" />

/**
 * Hydrated skills fixture for prompt rendering tests.
 *
 * Builtin skills are lazy wrappers whose descriptions are empty until the
 * template getter runs, so every expectation MUST derive from the same
 * `builtin` array that `buildAvailableSkills` hydrated. Calling
 * `createBuiltinSkills()` a second time for expected names/counts would compare
 * hydrated output against empty stubs and hide dropped rows.
 */
import { buildAvailableSkills } from "../../../src/agents/registry/available-skills"
import type { AvailableCategory, AvailableSkill } from "../../../src/agents/shared/dynamic-agent-prompt-builder"
import type { BrowserAutomationProvider } from "../../../src/config/schema"
import { createBuiltinSkills, type BuiltinSkill } from "../../../src/skills"
import { CATEGORY_DESCRIPTIONS } from "../../../src/shared/subagent/delegation-constants"
import { mergeCategories } from "../../../src/shared/tool/merge-categories"

export interface SkillsFixture {
  categories: AvailableCategory[]
  skills: AvailableSkill[]
  /** Same array used to hydrate `skills`; expectations must never re-create it. */
  builtin: BuiltinSkill[]
}

export interface SkillsFixtureOptions {
  browserProvider?: BrowserAutomationProvider
  disabledSkills?: Set<string>
}

export function buildSkillsFixture(options: SkillsFixtureOptions = {}): SkillsFixture {
  const opts = {
    browserProvider: options.browserProvider,
    disabledSkills: options.disabledSkills,
  }
  const builtin = createBuiltinSkills(opts)
  const skills = buildAvailableSkills(builtin, opts.browserProvider, opts.disabledSkills)

  const categories: AvailableCategory[] = Object.entries(mergeCategories(undefined)).map(([name]) => ({
    name,
    description: CATEGORY_DESCRIPTIONS[name] ?? "General tasks",
  }))

  return { categories, skills, builtin }
}
