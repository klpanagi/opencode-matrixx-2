/// <reference types="bun-types" />

/**
 * The compact switch is an env-resolved default parameter: no config key and no
 * skills-policy flag (that block's catchall would parse a boolean as a skill
 * entry). The production-path case proves the switch is wired into the real
 * Morpheus prompt, not merely present in the renderer.
 */
import { afterEach, describe, expect, it } from "bun:test"
import { createMorpheusAgent } from "../../../src/agents/definitions/morpheus"
import { buildCategorySkillsDelegationGuide } from "../../../src/agents/shared/dynamic-agent-prompt-builder"
import { buildSkillsFixture } from "./skills-section-fixture"

const ENV_KEY = "MATRIXX_COMPACT_SKILL_TABLE"
const savedEnv = process.env[ENV_KEY]

const LEGACY_HEADER = "| Skill | Expertise Domain |"
const COMPACT_HEADER = "| Skill | Trigger |"

afterEach(() => {
  if (savedEnv === undefined) delete process.env[ENV_KEY]
  else process.env[ENV_KEY] = savedEnv
})

describe("compact skill table switch", () => {
  it("renders the legacy table when the flag is false", () => {
    //#given: the hydrated fixture
    const { categories, skills } = buildSkillsFixture()

    //#when: the renderer is called with an explicit false
    const section = buildCategorySkillsDelegationGuide(categories, skills, false)

    //#then: the legacy header is back
    expect(section).toContain(LEGACY_HEADER)
    expect(section).not.toContain(COMPACT_HEADER)
  })

  it("renders the compact table when the flag is true", () => {
    //#given: the hydrated fixture
    const { categories, skills } = buildSkillsFixture()

    //#when: the renderer is called with an explicit true
    const section = buildCategorySkillsDelegationGuide(categories, skills, true)

    //#then: triggers replace descriptions
    expect(section).toContain(COMPACT_HEADER)
    expect(section).not.toContain(LEGACY_HEADER)
  })

  it("resolves the default from the environment", () => {
    //#given: the switch disabled through the environment
    process.env[ENV_KEY] = "0"
    const { categories, skills } = buildSkillsFixture()

    //#when: the renderer is called without a third argument
    const section = buildCategorySkillsDelegationGuide(categories, skills)

    //#then: the default parameter reads the env switch
    expect(section).toContain(LEGACY_HEADER)
  })

  it("resolves the default when the environment value is false", () => {
    //#given: the switch disabled with the spelled-out false value
    process.env[ENV_KEY] = "false"
    const { categories, skills } = buildSkillsFixture()

    //#when: the renderer is called without a third argument
    const section = buildCategorySkillsDelegationGuide(categories, skills)

    //#then: the default parameter reads the env switch
    expect(section).toContain(LEGACY_HEADER)
  })

  it("wires the switch into the production Morpheus prompt", () => {
    //#given: the real agent entrypoint and the hydrated fixture
    const { categories, skills } = buildSkillsFixture()
    const build = (): string =>
      createMorpheusAgent("anthropic/claude-sonnet-4", [], [], skills, categories).system ?? ""

    //#when: the switch is disabled, then unset
    process.env[ENV_KEY] = "0"
    const legacyPrompt = build()
    delete process.env[ENV_KEY]
    const compactPrompt = build()

    //#then: the production prompt honours both states
    expect(legacyPrompt).toContain(LEGACY_HEADER)
    expect(compactPrompt).toContain(COMPACT_HEADER)
  })
})
