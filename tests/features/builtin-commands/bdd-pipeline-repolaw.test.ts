import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { BDD_PIPELINE_TEMPLATE } from "../../../src/features/builtin-commands/templates/bdd-pipeline"
import { DEFAULT_DOD_COMMANDS, DOD_DESCRIPTION } from "../../../src/features/process-contract"
import { bddBackendSkill } from "../../../src/skills/builtin/bdd/bdd-backend"
import { bddContractSkill } from "../../../src/skills/builtin/bdd/bdd-contract"
import { bddFrontendSkill } from "../../../src/skills/builtin/bdd/bdd-frontend"
import { bddTestsSkill } from "../../../src/skills/builtin/bdd/bdd-tests"

const DOD_COMMAND = DEFAULT_DOD_COMMANDS.join(" && ")

const BDD_SKILLS = [
  { name: "bdd-backend", skill: bddBackendSkill, source: "src/skills/builtin/bdd/bdd-backend.ts" },
  { name: "bdd-contract", skill: bddContractSkill, source: "src/skills/builtin/bdd/bdd-contract.ts" },
  { name: "bdd-frontend", skill: bddFrontendSkill, source: "src/skills/builtin/bdd/bdd-frontend.ts" },
  { name: "bdd-tests", skill: bddTestsSkill, source: "src/skills/builtin/bdd/bdd-tests.ts" },
] as const

function readSource(relativePath: string): string {
  return readFileSync(join(import.meta.dir, "../../..", relativePath), "utf-8")
}

function expectMatrixxRepoLaw(template: string): void {
  expect(template).toMatch(/branch from `?dev`?/i)
  expect(template).toMatch(/PR targeting `?dev`?/i)
  expect(template).toMatch(/never `?master`?/i)
  expect(template).toMatch(/merge commit ONLY/i)
  expect(template).toMatch(/squash merge is disabled and forbidden/i)
  expect(template).toMatch(/never `?--no-verify`?/i)
  expect(template).toMatch(/never force-push/i)
  expect(template).toMatch(/no git automation/i)
}

function expectDemoScopedNoGit(template: string): void {
  expect(template).toContain("Generated demo projects")
  expect(template).toMatch(/NEVER run .*git/i)
  expect(template).toContain("pipeline runner")
  expect(template).toContain("version control")
}

function expectSharedDod(template: string): void {
  expect(template).toContain(DOD_COMMAND)
  expect(template).toContain(DOD_DESCRIPTION)
  expect(template).toContain("lsp_diagnostics clean (0 errors)")
}

function expectTestPlacement(template: string): void {
  expect(template).toMatch(/co-located/i)
  expect(template).toContain("generated demo projects")
  expect(template).toMatch(/tests\/`? mirror/i)
  expect(template).toContain("src/**/*.test.ts")
}

describe("bdd-pipeline template repo law and DoD parity", () => {
  test("scopes the no-git rule to generated demo projects", () => {
    //#given the bdd-pipeline command template
    //#when we read its git rule
    //#then the absolute no-git rule is scoped to generated demo projects
    expectDemoScopedNoGit(BDD_PIPELINE_TEMPLATE)
  })

  test("states the Matrixx repository shipping law", () => {
    //#given the repo law: PRs target dev, never master, merge commit only, no squash
    //#when we read the bdd-pipeline template
    //#then the Matrixx contribution path follows the same law
    expectMatrixxRepoLaw(BDD_PIPELINE_TEMPLATE)
  })

  test("references the shared definition-of-done gate and clean lsp_diagnostics", () => {
    //#given the shared definition-of-done source
    //#when we read the bdd-pipeline template
    //#then it interpolates the shared gate and requires clean diagnostics
    expectSharedDod(BDD_PIPELINE_TEMPLATE)
  })

  test("does not hardcode the definition-of-done command literal in source", () => {
    //#given the bdd-pipeline template source file
    //#when we inspect its source text
    //#then the shared DoD command is imported/interpolated, not duplicated
    const source = readSource("src/features/builtin-commands/templates/bdd-pipeline.ts")
    expect(source).not.toContain("bun run test")
  })
})

describe("bdd skills repo law, DoD parity, and test placement", () => {
  for (const { name, skill, source } of BDD_SKILLS) {
    test(`${name} scopes no-git to demo projects and states Matrixx repo law`, () => {
      //#given the BDD skill template
      //#when we read its git rule
      //#then demo projects never run git and Matrixx contributions follow repo law
      expectDemoScopedNoGit(skill.template)
      expectMatrixxRepoLaw(skill.template)
    })

    test(`${name} references the shared definition-of-done gate and clean lsp_diagnostics`, () => {
      //#given the shared definition-of-done source
      //#when we read the BDD skill template
      //#then it interpolates the shared gate and requires clean diagnostics
      expectSharedDod(skill.template)
    })

    test(`${name} states the test placement rule`, () => {
      //#given Matrixx tests live under tests/ while demo tests are co-located
      //#when we read the BDD skill template
      //#then the placement boundary is explicit
      expectTestPlacement(skill.template)
    })

    test(`${name} source does not duplicate the definition-of-done command literal`, () => {
      //#given the BDD skill source file
      //#when we inspect its source text
      //#then the shared DoD command is imported/interpolated, not duplicated
      expect(readSource(source)).not.toContain("bun run test")
    })
  }
})
