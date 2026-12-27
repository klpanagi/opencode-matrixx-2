import { z } from "zod"

export const ProcessDefinitionOfDoneConfigSchema = z.object({
  commands: z
    .array(z.string())
    .default(["bun run test"])
    .describe('Single definition-of-done command list (default: ["bun run test"])'),
  require_lsp_clean: z
    .boolean()
    .default(true)
    .describe("Require clean lsp_diagnostics before completion (default: true)"),
})

export type ProcessDefinitionOfDoneConfig = z.infer<typeof ProcessDefinitionOfDoneConfigSchema>

export const ProcessVerificationLedgerConfigSchema = z.object({
  enabled: z
    .boolean()
    .default(false)
    .describe("Enable the verification ledger (default: false, opt-in; owned by verification-layer P1)"),
})

export type ProcessVerificationLedgerConfig = z.infer<typeof ProcessVerificationLedgerConfigSchema>

export const ProcessVerifyGateConfigSchema = z.object({
  required: z
    .boolean()
    .default(false)
    .describe("Require the verify gate (default: false, opt-in; owned by verification-layer P1)"),
})

export type ProcessVerifyGateConfig = z.infer<typeof ProcessVerifyGateConfigSchema>

export const ProcessStrictGatesConfigSchema = z.object({
  seraph: z.boolean().default(true).describe("Seraph always runs before planning (default: true)"),
  smith: z.boolean().default(true).describe("Smith always runs after the plan (default: true)"),
})

export type ProcessStrictGatesConfig = z.infer<typeof ProcessStrictGatesConfigSchema>

export const ProcessConfigSchema = z.object({
  definition_of_done: ProcessDefinitionOfDoneConfigSchema.prefault({}).describe(
    "Definition-of-done verification configuration",
  ),
  verification_ledger: ProcessVerificationLedgerConfigSchema.prefault({}).describe(
    "Verification ledger configuration (opt-in)",
  ),
  verify_gate: ProcessVerifyGateConfigSchema.prefault({}).describe("Verify gate configuration (opt-in)"),
  strict_gates: ProcessStrictGatesConfigSchema.prefault({}).describe(
    "Strict gate enforcement for planning and review",
  ),
})

export type ProcessConfig = z.infer<typeof ProcessConfigSchema>
export type ProcessConfigInput = z.input<typeof ProcessConfigSchema>

/**
 * Resolve the effective process config with built-in nested defaults.
 * Absent `process` resolves to all defaults; partial nested input merges with defaults.
 */
export function resolveProcessConfig(input?: ProcessConfigInput | null): ProcessConfig {
  return ProcessConfigSchema.parse(input ?? {})
}
