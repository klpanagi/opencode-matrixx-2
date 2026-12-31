/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  DEFAULT_DOD_COMMANDS,
  DEFAULT_REQUIRE_LSP_CLEAN,
  DOD_DESCRIPTION,
  resolveDefinitionOfDone,
  resolveDodTemplateSnippet,
} from "../../../src/features/process-contract"
import { qualityGateSkill } from "../../../src/skills/builtin/core/quality-gate"

const REPO_ROOT = join(import.meta.dir, "../../..")

describe("process-contract definition of done", () => {
  test("exposes the default DoD command list", () => {
    //#given the shared default DoD commands
    const expected = ["bun run test"]

    //#when reading DEFAULT_DOD_COMMANDS
    const commands = DEFAULT_DOD_COMMANDS

    //#then it deep-equals the single default command list
    expect(commands).toEqual(expected)
  })

  test("exposes the default require-lsp-clean flag", () => {
    //#given the shared default flag
    //#when reading DEFAULT_REQUIRE_LSP_CLEAN
    const requireLspClean = DEFAULT_REQUIRE_LSP_CLEAN

    //#then it defaults to true
    expect(requireLspClean).toBe(true)
  })

  test("resolveDefinitionOfDone resolves built-in defaults when input is absent", () => {
    //#given no process config
    //#when resolving the definition of done
    const resolved = resolveDefinitionOfDone()

    //#then it returns the built-in defaults
    expect(resolved).toEqual({ commands: ["bun run test"], requireLspClean: true })
  })

  test("resolveDefinitionOfDone resolves built-in defaults for null", () => {
    //#given an explicit null process config
    const input = null

    //#when resolving the definition of done
    const resolved = resolveDefinitionOfDone(input)

    //#then it returns the built-in defaults
    expect(resolved).toEqual({ commands: ["bun run test"], requireLspClean: true })
  })

  test("resolveDefinitionOfDone resolves built-in defaults for an empty object", () => {
    //#given an empty process config
    const input = {}

    //#when resolving the definition of done
    const resolved = resolveDefinitionOfDone(input)

    //#then it returns the built-in defaults
    expect(resolved).toEqual({ commands: ["bun run test"], requireLspClean: true })
  })

  test("resolveDefinitionOfDone applies explicit partial overrides", () => {
    //#given a process config overriding both DoD fields
    const input = {
      definition_of_done: { commands: ["bun test"], require_lsp_clean: false },
    }

    //#when resolving the definition of done
    const resolved = resolveDefinitionOfDone(input)

    //#then both overrides take effect
    expect(resolved).toEqual({ commands: ["bun test"], requireLspClean: false })
  })

  test("resolveDefinitionOfDone keeps defaults for missing nested fields", () => {
    //#given a process config overriding only the commands list
    const input = {
      definition_of_done: { commands: ["custom"] },
    }

    //#when resolving the definition of done
    const resolved = resolveDefinitionOfDone(input)

    //#then commands are overridden and requireLspClean stays true
    expect(resolved).toEqual({ commands: ["custom"], requireLspClean: true })
  })
})

describe("resolveDodTemplateSnippet", () => {
  test("resolves the default snippet with LSP gate enabled", () => {
    //#given no process config
    //#when resolving the template snippet
    const snippet = resolveDodTemplateSnippet()

    //#then every field matches the default templates
    expect(snippet).toEqual({
      command: "bun run test",
      requireLspClean: true,
      lspGate: "- lsp_diagnostics clean (0 errors) required on the generated files.",
      lspRequirement:
        "LSP gate: require clean `lsp_diagnostics` (0 errors on the project and every changed file) before reporting done.",
      lspEvidence: "✅ lsp_diagnostics — 0 errors",
      auditLspGate:
        "- lsp_diagnostics clean (0 errors) required on files in scope (shared definition-of-done LSP gate); record the raw output as corroborating evidence for the diagnostics dimension.",
    })
  })

  test("joins multiple commands with && and preserves the default LSP variant", () => {
    //#given a process config with multiple commands
    const process = { definition_of_done: { commands: ["bun run lint", "bun run test"] } }

    //#when resolving the template snippet
    const snippet = resolveDodTemplateSnippet(process)

    //#then commands are joined and LSP stays required
    expect(snippet.command).toBe("bun run lint && bun run test")
    expect(snippet.requireLspClean).toBe(true)
    expect(snippet.lspGate).toBe(
      "- lsp_diagnostics clean (0 errors) required on the generated files.",
    )
  })

  test("disables every LSP requirement and switches to advisory wording when require_lsp_clean is false", () => {
    //#given a process config disabling the clean-LSP requirement
    const process = { definition_of_done: { require_lsp_clean: false } }

    //#when resolving the template snippet
    const snippet = resolveDodTemplateSnippet(process)

    //#then requirement/evidence are empty and both gates are advisory
    expect(snippet.requireLspClean).toBe(false)
    expect(snippet.lspRequirement).toBe("")
    expect(snippet.lspEvidence).toBe("")
    expect(snippet.lspGate).toBe("- lsp_diagnostics advisory on the generated files.")
    expect(snippet.auditLspGate).toBe(
      "- lsp_diagnostics (read-only) for files in scope as corroborating evidence.",
    )
  })

  test("treats explicit null as built-in defaults", () => {
    //#given an explicit null process config
    //#when resolving the template snippet
    const snippet = resolveDodTemplateSnippet(null)

    //#then the default values are returned
    expect(snippet.command).toBe("bun run test")
    expect(snippet.requireLspClean).toBe(true)
  })
})

describe("DOD_DESCRIPTION", () => {
  test("describes the full run-ci.sh pipeline", () => {
    //#given the shared pipeline description
    const description = DOD_DESCRIPTION

    //#when scanning the pipeline steps
    //#then every step from script/run-ci.sh is named
    expect(description).toContain("bun install")
    expect(description).toContain("bun run typecheck")
    expect(description).toContain("bun run lint")
    expect(description).toMatch(/isolated/i)
    expect(description).toContain("script/mock-heavy-list.txt")
    expect(description).toMatch(/remaining tests/i)
    expect(description).toContain("find tests script -name '*.test.ts'")
    expect(description).toContain("bun run build")
    expect(description).toContain("dist/index.js")
    expect(description).toContain("dist/index.d.ts")
  })

  test("does not duplicate the default DoD command literal", () => {
    //#given the shared default commands
    const commands = DEFAULT_DOD_COMMANDS

    //#when checking the description for duplicated literals
    //#then no default command literal appears in the description
    for (const command of commands) {
      expect(DOD_DESCRIPTION).not.toContain(command)
    }
  })
})

describe("quality-gate skill shared DoD reuse", () => {
  test("interpolates the shared DoD command string into the template", () => {
    //#given the shared default DoD command string
    const gateCommand = DEFAULT_DOD_COMMANDS.join(" && ")

    //#when scanning the quality-gate template
    const template = qualityGateSkill.template

    //#then the shared command string is present
    expect(template).toContain(gateCommand)
  })

  test("embeds the shared DOD_DESCRIPTION pipeline text", () => {
    //#given the shared pipeline description
    const description = DOD_DESCRIPTION

    //#when scanning the quality-gate template
    const template = qualityGateSkill.template

    //#then the full pipeline description is present
    expect(template).toContain(description)
  })

  test("requires clean lsp_diagnostics and records its evidence", () => {
    //#given the resolved default DoD
    const resolved = resolveDefinitionOfDone()

    //#when scanning the quality-gate template
    const template = qualityGateSkill.template

    //#then the lsp clean requirement and evidence line are present
    expect(resolved.requireLspClean).toBe(true)
    expect(template).toContain("lsp_diagnostics")
    expect(template).toContain("✅ lsp_diagnostics — 0 errors")
  })

  test("quality-gate source carries no independent DoD command literal", () => {
    //#given the quality-gate skill source
    const source = readFileSync(join(REPO_ROOT, "src/skills/builtin/core/quality-gate.ts"), "utf8")

    //#when counting default command literals and checking imports
    const literalOccurrences = source.split("bun run test").length - 1

    //#then it imports the shared DoD from process-contract and carries no literal
    expect(source).toContain("features/process-contract")
    expect(source).toContain("DOD_DESCRIPTION")
    expect(source).toContain("resolveDodTemplateSnippet")
    expect(literalOccurrences).toBe(0)
  })
})
