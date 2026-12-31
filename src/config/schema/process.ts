import { z } from "zod"

const commandsSchema = z
  .array(
    z
      .string()
      .min(1)
      .refine((command) => command.trim().length > 0, {
        message: "definition-of-done commands must not be empty or whitespace",
      }),
  )
  .min(1)
  .describe('Single definition-of-done command list (default: ["bun run test"])')
const requireLspCleanSchema = z
  .boolean()
  .describe("Require clean lsp_diagnostics before completion (default: true)")
const enabledSchema = z
  .boolean()
  .describe("Enable the verification ledger (default: false, opt-in; owned by verification-layer P1)")
const requiredSchema = z
  .boolean()
  .describe("Require the verify gate (default: false, opt-in; owned by verification-layer P1)")
const seraphSchema = z.boolean().describe("Seraph always runs before planning (default: true)")
const smithSchema = z.boolean().describe("Smith always runs after the plan (default: true)")

export const ProcessDefinitionOfDoneConfigSchema = z.object({
  commands: commandsSchema.optional(),
  require_lsp_clean: requireLspCleanSchema.optional(),
})

export type ProcessDefinitionOfDoneConfig = z.infer<typeof ProcessDefinitionOfDoneConfigSchema>

export const ProcessVerificationLedgerConfigSchema = z.object({
  enabled: enabledSchema.optional(),
})

export type ProcessVerificationLedgerConfig = z.infer<typeof ProcessVerificationLedgerConfigSchema>

export const ProcessVerifyGateConfigSchema = z.object({
  required: requiredSchema.optional(),
})

export type ProcessVerifyGateConfig = z.infer<typeof ProcessVerifyGateConfigSchema>

export const ProcessStrictGatesConfigSchema = z.object({
  seraph: seraphSchema.optional(),
  smith: smithSchema.optional(),
})

export type ProcessStrictGatesConfig = z.infer<typeof ProcessStrictGatesConfigSchema>

export const ProcessConfigSchema = z.object({
  definition_of_done: ProcessDefinitionOfDoneConfigSchema.optional().describe(
    "Definition-of-done verification configuration",
  ),
  verification_ledger: ProcessVerificationLedgerConfigSchema.optional().describe(
    "Verification ledger configuration (opt-in)",
  ),
  verify_gate: ProcessVerifyGateConfigSchema.optional().describe("Verify gate configuration (opt-in)"),
  strict_gates: ProcessStrictGatesConfigSchema.optional().describe(
    "Strict gate enforcement for planning and review",
  ),
})

export type ProcessConfig = z.infer<typeof ProcessConfigSchema>
export type ProcessConfigInput = z.input<typeof ProcessConfigSchema>

const ResolvedProcessDefinitionOfDoneConfigSchema = z.object({
  commands: commandsSchema.default(["bun run test"]),
  require_lsp_clean: requireLspCleanSchema.default(true),
})

const ResolvedProcessVerificationLedgerConfigSchema = z.object({
  enabled: enabledSchema.default(false),
})

const ResolvedProcessVerifyGateConfigSchema = z.object({
  required: requiredSchema.default(false),
})

const ResolvedProcessStrictGatesConfigSchema = z.object({
  seraph: seraphSchema.default(true),
  smith: smithSchema.default(true),
})

export const ResolvedProcessConfigSchema = z.object({
  definition_of_done: ResolvedProcessDefinitionOfDoneConfigSchema.prefault({}).describe(
    "Definition-of-done verification configuration",
  ),
  verification_ledger: ResolvedProcessVerificationLedgerConfigSchema.prefault({}).describe(
    "Verification ledger configuration (opt-in)",
  ),
  verify_gate: ResolvedProcessVerifyGateConfigSchema.prefault({}).describe("Verify gate configuration (opt-in)"),
  strict_gates: ResolvedProcessStrictGatesConfigSchema.prefault({}).describe(
    "Strict gate enforcement for planning and review",
  ),
})

export type ResolvedProcessConfig = z.infer<typeof ResolvedProcessConfigSchema>

/**
 * Resolve the effective process config with built-in nested defaults.
 * Absent `process` resolves to all defaults; partial nested input merges with defaults.
 */
export function resolveProcessConfig(
  input?: ProcessConfigInput | ProcessConfig | null,
): ResolvedProcessConfig {
  return ResolvedProcessConfigSchema.parse(input ?? {})
}
