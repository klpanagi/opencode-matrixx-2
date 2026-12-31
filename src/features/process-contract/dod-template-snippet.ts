import type { ProcessConfigInput } from "../../config/schema/process"
import { resolveDefinitionOfDone } from "./definition-of-done"

export interface DodTemplateSnippet {
  command: string
  requireLspClean: boolean
  lspGate: string
  lspRequirement: string
  lspEvidence: string
  auditLspGate: string
}

export function resolveDodTemplateSnippet(
  processConfig?: ProcessConfigInput | null,
): DodTemplateSnippet {
  const { commands, requireLspClean } = resolveDefinitionOfDone(processConfig)
  return {
    command: commands.join(" && "),
    requireLspClean,
    lspGate: requireLspClean
      ? "- lsp_diagnostics clean (0 errors) required on the generated files."
      : "- lsp_diagnostics advisory on the generated files.",
    lspRequirement: requireLspClean
      ? "LSP gate: require clean `lsp_diagnostics` (0 errors on the project and every changed file) before reporting done."
      : "",
    lspEvidence: requireLspClean ? "✅ lsp_diagnostics — 0 errors" : "",
    auditLspGate: requireLspClean
      ? "- lsp_diagnostics clean (0 errors) required on files in scope (shared definition-of-done LSP gate); record the raw output as corroborating evidence for the diagnostics dimension."
      : "- lsp_diagnostics (read-only) for files in scope as corroborating evidence.",
  }
}
