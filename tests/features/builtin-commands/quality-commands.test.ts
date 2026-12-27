import { describe, expect, test } from "bun:test"
import { BuiltinCommandNameSchema } from "../../../src/config/schema/commands"
import { buildBuiltinCommandEntries } from "../../../src/features/builtin-commands/commands.transform"
import { QUALITY_AUDIT_TEMPLATE } from "../../../src/features/builtin-commands/templates/quality-audit"
import { DEFAULT_DOD_COMMANDS, DOD_DESCRIPTION } from "../../../src/features/process-contract"

const RETIRED_QUALITY_COMMAND = ["quality", "assurance"].join("-")

describe("quality-audit template", () => {
  test("should export a non-empty template string", () => {
    //#given the quality-audit template
    //#when we access the template
    //#then it should be a non-empty string
    expect(typeof QUALITY_AUDIT_TEMPLATE).toBe("string")
    expect(QUALITY_AUDIT_TEMPLATE.length).toBeGreaterThan(0)
  })

  test("should default to project scope so a bare invocation resolves", () => {
    //#given the target-less default is self-contradictory when module is the default
    //#when we read the scope default
    //#then the default scope is project (target-optional), not module
    expect(QUALITY_AUDIT_TEMPLATE).toContain("(default: project)")
    expect(QUALITY_AUDIT_TEMPLATE).not.toContain("(default: module)")
  })

  test("should state that module scope requires a target", () => {
    //#given module scope is 'the directory containing --target'
    //#when we read the target requirement
    //#then module scope is named as target-requiring
    expect(QUALITY_AUDIT_TEMPLATE).toContain("file and module scope")
  })

  test("should name module-without-target in the resolve-or-stop failure list", () => {
    //#given the Step-1 guard stops on unresolvable scope
    //#when we read the failure enumeration
    //#then module scope without a target is an explicit failure case
    expect(QUALITY_AUDIT_TEMPLATE).toContain("file or module scope")
    expect(QUALITY_AUDIT_TEMPLATE).toContain("without a target")
  })

  test("should use the shared definition-of-done commands and description", () => {
    //#given the shared definition-of-done source
    const dodCommand = DEFAULT_DOD_COMMANDS.join(" && ")

    //#when we read the audit template
    //#then it interpolates the shared gate instead of a separate command literal
    expect(QUALITY_AUDIT_TEMPLATE).toContain(dodCommand)
    expect(QUALITY_AUDIT_TEMPLATE).toContain(DOD_DESCRIPTION)
  })

  test("should require clean lsp_diagnostics", () => {
    //#given the shared definition-of-done LSP requirement
    //#when we read the audit template
    //#then clean lsp_diagnostics is part of gathering
    expect(QUALITY_AUDIT_TEMPLATE).toContain("lsp_diagnostics")
    expect(QUALITY_AUDIT_TEMPLATE).toContain("lsp_diagnostics clean (0 errors)")
  })

  test("should not reference removed quality command variants", () => {
    //#given the retired quality command was deleted with no alias
    //#when we read the audit template
    //#then no stale assurance-only reporting fields remain
    expect(QUALITY_AUDIT_TEMPLATE.toLowerCase()).not.toContain("assurance")
  })
})

describe("quality command registration", () => {
  test("should register quality-audit and not the retired command", () => {
    //#given the builtin command registry
    //#when we load all builtin commands
    //#then quality-audit is present and the retired id is absent
    const names = Object.keys(buildBuiltinCommandEntries())
    expect(names).toContain("quality-audit")
    expect(names).not.toContain(RETIRED_QUALITY_COMMAND)
  })

  test("should accept quality-audit and reject the retired command in the config disabled_commands enum", () => {
    //#given the config-level BuiltinCommandNameSchema enum
    //#when we validate the quality command names
    //#then only quality-audit is accepted (so it can be listed in disabled_commands)
    expect(BuiltinCommandNameSchema.safeParse("quality-audit").success).toBe(true)
    expect(BuiltinCommandNameSchema.safeParse(RETIRED_QUALITY_COMMAND).success).toBe(false)
  })
})
