/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test"
import { resetActiveProcessConfig, setActiveProcessConfig } from "../../src/features/process-contract"
import { bddBackendSkill } from "../../src/skills/builtin/bdd/bdd-backend"
import { bddContractSkill } from "../../src/skills/builtin/bdd/bdd-contract"
import { bddFrontendSkill } from "../../src/skills/builtin/bdd/bdd-frontend"
import { bddTestsSkill } from "../../src/skills/builtin/bdd/bdd-tests"
import { qualityGateSkill } from "../../src/skills/builtin/core/quality-gate"
import { createBuiltinSkills } from "../../src/skills/loader/factories"
import { clearLazyTemplateCache } from "../../src/skills/loader/lazy-skill-helper"

const DOD_SKILL_NAMES = [
  "quality-gate",
  "bdd-backend",
  "bdd-contract",
  "bdd-frontend",
  "bdd-tests",
] as const

const BDD_SKILL_NAMES = ["bdd-backend", "bdd-contract", "bdd-frontend", "bdd-tests"] as const

const DEFAULT_EXPORTS = {
  "quality-gate": qualityGateSkill,
  "bdd-backend": bddBackendSkill,
  "bdd-contract": bddContractSkill,
  "bdd-frontend": bddFrontendSkill,
  "bdd-tests": bddTestsSkill,
} as const

function templatesByName(skills: ReturnType<typeof createBuiltinSkills>): Record<string, string> {
  const result: Record<string, string> = {}
  for (const name of DOD_SKILL_NAMES) {
    const skill = skills.find((candidate) => candidate.name === name)
    if (!skill) throw new Error(`missing skill ${name}`)
    result[name] = skill.template
  }
  return result
}

describe("process config definition-of-done wiring for skills", () => {
  afterEach(() => {
    resetActiveProcessConfig()
    clearLazyTemplateCache()
  })

  test("custom DoD commands flow into quality-gate and all 4 bdd templates", () => {
    //#given a process config overriding definition-of-done commands
    clearLazyTemplateCache()
    const process = { definition_of_done: { commands: ["custom-gate"] } }

    //#when builtin skills are created with the process config
    const templates = templatesByName(createBuiltinSkills({ process }))

    //#then every DoD skill interpolates the custom command and not the default
    for (const name of DOD_SKILL_NAMES) {
      expect(templates[name]).toContain("custom-gate")
      expect(templates[name]).not.toContain("bun run test")
    }
  })

  test("require_lsp_clean false flows into quality-gate and all 4 bdd templates", () => {
    //#given a process config disabling the clean-LSP requirement
    clearLazyTemplateCache()
    const process = { definition_of_done: { require_lsp_clean: false } }

    //#when builtin skills are created with the process config
    const templates = templatesByName(createBuiltinSkills({ process }))

    //#then quality-gate drops the LSP gate requirement and evidence line
    expect(templates["quality-gate"]).not.toContain("LSP gate: require clean")
    expect(templates["quality-gate"]).not.toContain("✅ lsp_diagnostics — 0 errors")

    //#then the bdd skills switch to the advisory LSP string
    for (const name of BDD_SKILL_NAMES) {
      expect(templates[name]).toContain("lsp_diagnostics advisory on the generated files.")
      expect(templates[name]).not.toContain(
        "lsp_diagnostics clean (0 errors) required on the generated files.",
      )
    }
  })

  test("default createBuiltinSkills templates match the static default exports", () => {
    //#given no process config
    clearLazyTemplateCache()

    //#when builtin skills are created with defaults
    const templates = templatesByName(createBuiltinSkills())

    //#then each DoD skill template equals its static default export
    for (const name of DOD_SKILL_NAMES) {
      expect(templates[name]).toBe(DEFAULT_EXPORTS[name].template)
    }
  })

  test("default hydration does not poison a subsequent custom DoD build", () => {
    //#given the default skills are hydrated first
    clearLazyTemplateCache()
    const defaultTemplates = templatesByName(createBuiltinSkills())
    expect(defaultTemplates["quality-gate"]).toContain("bun run test")

    //#when a custom process config is built without clearing the cache
    const process = { definition_of_done: { commands: ["custom-gate"] } }
    const customTemplates = templatesByName(createBuiltinSkills({ process }))

    //#then the custom build still reflects its own DoD config
    for (const name of DOD_SKILL_NAMES) {
      expect(customTemplates[name]).toContain("custom-gate")
      expect(customTemplates[name]).not.toContain("bun run test")
    }
  })

  test("custom hydration does not poison a subsequent default build", () => {
    //#given a custom process config is hydrated first
    clearLazyTemplateCache()
    const process = { definition_of_done: { commands: ["custom-gate"] } }
    const customTemplates = templatesByName(createBuiltinSkills({ process }))
    expect(customTemplates["quality-gate"]).toContain("custom-gate")

    //#when the default skills are built without clearing the cache
    const defaultTemplates = templatesByName(createBuiltinSkills())

    //#then the default build keeps the default DoD content
    for (const name of DOD_SKILL_NAMES) {
      expect(defaultTemplates[name]).toBe(DEFAULT_EXPORTS[name].template)
      expect(defaultTemplates[name]).not.toContain("custom-gate")
    }
  })

  test("active process config is inherited when no process option is supplied", () => {
    //#given an active process config set at plugin setup
    clearLazyTemplateCache()
    setActiveProcessConfig({
      definition_of_done: { commands: ["bun run active-test"], require_lsp_clean: false },
    })

    //#when builtin skills are created without an explicit process option
    const templates = templatesByName(createBuiltinSkills())

    //#then every DoD skill inherits the active command and LSP variant
    for (const name of DOD_SKILL_NAMES) {
      expect(templates[name]).toContain("bun run active-test")
      expect(templates[name]).not.toContain("bun run test")
    }
    expect(templates["quality-gate"]).not.toContain("LSP gate: require clean")
    expect(templates["quality-gate"]).not.toContain("✅ lsp_diagnostics — 0 errors")
    for (const name of BDD_SKILL_NAMES) {
      expect(templates[name]).toContain("lsp_diagnostics advisory on the generated files.")
    }
  })

  test("explicit process config overrides the active process config", () => {
    //#given an active process config
    clearLazyTemplateCache()
    setActiveProcessConfig({ definition_of_done: { commands: ["bun run active-test"] } })

    //#when an explicit process config is supplied
    const process = { definition_of_done: { commands: ["explicit-gate"] } }
    const templates = templatesByName(createBuiltinSkills({ process }))

    //#then the explicit config wins over the active config
    for (const name of DOD_SKILL_NAMES) {
      expect(templates[name]).toContain("explicit-gate")
      expect(templates[name]).not.toContain("bun run active-test")
    }
  })

  test("explicit null process option uses defaults even when an active config is set", () => {
    //#given an active process config
    clearLazyTemplateCache()
    setActiveProcessConfig({ definition_of_done: { commands: ["bun run active-test"] } })

    //#when built with explicit null
    const templates = templatesByName(createBuiltinSkills({ process: null }))

    //#then built-in defaults are used and the active config is ignored
    for (const name of DOD_SKILL_NAMES) {
      expect(templates[name]).toBe(DEFAULT_EXPORTS[name].template)
      expect(templates[name]).toContain("bun run test")
      expect(templates[name]).not.toContain("bun run active-test")
    }
  })

  test("cache keys keep distinct configs separated across A -> B -> A builds", () => {
    //#given two distinct process configs
    clearLazyTemplateCache()
    const configA = { definition_of_done: { commands: ["gate-a"] } }
    const configB = { definition_of_done: { commands: ["gate-b"] } }

    //#when building A, then B, then A again without clearing the cache
    const firstA = templatesByName(createBuiltinSkills({ process: configA }))
    const secondB = templatesByName(createBuiltinSkills({ process: configB }))
    const secondA = templatesByName(createBuiltinSkills({ process: configA }))

    //#then each build reflects its own config with no cross-contamination
    for (const name of DOD_SKILL_NAMES) {
      expect(firstA[name]).toContain("gate-a")
      expect(firstA[name]).not.toContain("gate-b")
      expect(secondB[name]).toContain("gate-b")
      expect(secondB[name]).not.toContain("gate-a")
      expect(secondA[name]).toContain("gate-a")
      expect(secondA[name]).not.toContain("gate-b")
      expect(secondA[name]).toBe(firstA[name])
    }
  })
})
