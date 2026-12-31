/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test"
import { resetActiveProcessConfig, setActiveProcessConfig } from "../../../src/features/process-contract"
import { buildBuiltinCommandEntries } from "../../../src/features/builtin-commands/commands.transform"
import {
  createBddPipelineTemplate,
  BDD_PIPELINE_TEMPLATE,
} from "../../../src/features/builtin-commands/templates/bdd-pipeline"
import {
  createQualityAuditTemplate,
  QUALITY_AUDIT_TEMPLATE,
} from "../../../src/features/builtin-commands/templates/quality-audit"

describe("process config definition-of-done wiring for command templates", () => {
  afterEach(() => {
    resetActiveProcessConfig()
  })

  test("custom DoD commands flow into quality-audit and bdd-pipeline templates", () => {
    //#given a process config overriding definition-of-done commands
    const process = { definition_of_done: { commands: ["custom-gate"] } }

    //#when command entries are built with the process config
    const entries = buildBuiltinCommandEntries(undefined, process)

    //#then both templates interpolate the custom command and not the default
    const qualityAudit = entries["quality-audit"]?.template ?? ""
    const bddPipeline = entries["bdd-pipeline"]?.template ?? ""
    expect(qualityAudit).toContain("custom-gate")
    expect(qualityAudit).not.toContain("bun run test")
    expect(bddPipeline).toContain("custom-gate")
    expect(bddPipeline).not.toContain("bun run test")
  })

  test("default entries keep the current default templates wrapped in command-instruction", () => {
    //#given no process config
    //#when command entries are built with defaults
    const entries = buildBuiltinCommandEntries()

    //#then both entries wrap the byte-identical default templates
    expect(entries["quality-audit"]?.template).toBe(
      `<command-instruction>\n${QUALITY_AUDIT_TEMPLATE}\n</command-instruction>\n\n<user-request>\n$ARGUMENTS\n</user-request>`,
    )
    expect(entries["bdd-pipeline"]?.template).toBe(
      `<command-instruction>\n${BDD_PIPELINE_TEMPLATE}\n</command-instruction>\n\n<user-request>\n$ARGUMENTS\n</user-request>`,
    )
    expect(createQualityAuditTemplate()).toBe(QUALITY_AUDIT_TEMPLATE)
    expect(createBddPipelineTemplate()).toBe(BDD_PIPELINE_TEMPLATE)
  })

  test("require_lsp_clean false flows into quality-audit and bdd-pipeline templates", () => {
    //#given a process config disabling the clean-LSP requirement
    const process = { definition_of_done: { require_lsp_clean: false } }

    //#when command entries are built with the process config
    const entries = buildBuiltinCommandEntries(undefined, process)

    //#then quality-audit switches to the read-only LSP advisory text
    const qualityAudit = entries["quality-audit"]?.template ?? ""
    expect(qualityAudit).not.toContain("lsp_diagnostics clean (0 errors) required on files in scope")
    expect(qualityAudit).toContain(
      "- lsp_diagnostics (read-only) for files in scope as corroborating evidence.",
    )

    //#then bdd-pipeline switches to the advisory LSP string
    const bddPipeline = entries["bdd-pipeline"]?.template ?? ""
    expect(bddPipeline).not.toContain("lsp_diagnostics clean (0 errors) required on the generated files.")
    expect(bddPipeline).toContain("- lsp_diagnostics advisory on the generated files.")
  })

  test("active process config is inherited when buildBuiltinCommandEntries is called with no process", () => {
    //#given an active process config set at plugin setup
    setActiveProcessConfig({ definition_of_done: { commands: ["bun run active-test"] } })

    //#when command entries are built without a process argument
    const entries = buildBuiltinCommandEntries()

    //#then both templates inherit the active command
    expect(entries["quality-audit"]?.template).toContain("bun run active-test")
    expect(entries["quality-audit"]?.template).not.toContain("bun run test")
    expect(entries["bdd-pipeline"]?.template).toContain("bun run active-test")
    expect(entries["bdd-pipeline"]?.template).not.toContain("bun run test")
  })

  test("explicit process config overrides the active process config", () => {
    //#given an active process config
    setActiveProcessConfig({ definition_of_done: { commands: ["bun run active-test"] } })

    //#when an explicit process config is supplied
    const entries = buildBuiltinCommandEntries(undefined, {
      definition_of_done: { commands: ["explicit-gate"] },
    })

    //#then the explicit config wins over the active config
    expect(entries["quality-audit"]?.template).toContain("explicit-gate")
    expect(entries["quality-audit"]?.template).not.toContain("bun run active-test")
    expect(entries["bdd-pipeline"]?.template).toContain("explicit-gate")
    expect(entries["bdd-pipeline"]?.template).not.toContain("bun run active-test")
  })

  test("explicit null uses default templates even when an active config is set", () => {
    //#given an active process config
    setActiveProcessConfig({ definition_of_done: { commands: ["bun run active-test"] } })

    //#when command entries are built with explicit null
    const entries = buildBuiltinCommandEntries(undefined, null)

    //#then defaults are used and the active config is ignored
    expect(entries["quality-audit"]?.template).toBe(
      `<command-instruction>\n${QUALITY_AUDIT_TEMPLATE}\n</command-instruction>\n\n<user-request>\n$ARGUMENTS\n</user-request>`,
    )
    expect(entries["bdd-pipeline"]?.template).toBe(
      `<command-instruction>\n${BDD_PIPELINE_TEMPLATE}\n</command-instruction>\n\n<user-request>\n$ARGUMENTS\n</user-request>`,
    )
    expect(entries["quality-audit"]?.template).not.toContain("bun run active-test")
    expect(entries["bdd-pipeline"]?.template).not.toContain("bun run active-test")
  })
})
