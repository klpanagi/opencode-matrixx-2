import { z } from "zod"

export const TddEnforcerConfigSchema = z.object({
  /** Enable the tdd-enforcer skill (RED-GREEN-REFACTOR enforcement, bun test conventions). Default: true (fail-closed; set enabled:false to opt out). */
  enabled: z.boolean().default(true),
})

export type TddEnforcerConfig = z.infer<typeof TddEnforcerConfigSchema>
export type TddEnforcerConfigInput = z.input<typeof TddEnforcerConfigSchema>

/**
 * Resolve the effective tdd_enforcer config with built-in defaults.
 * `MatrixxConfig.tdd_enforcer` is optional, so call sites MUST resolve
 * explicitly instead of reading raw fields: an absent block (or an absent
 * `enabled` key) resolves to enabled=true (fail-closed); only an explicit
 * `enabled:false` opts out.
 */
export function resolveTddEnforcerConfig(
  input?: TddEnforcerConfigInput | null,
): TddEnforcerConfig {
  return TddEnforcerConfigSchema.parse(input ?? {})
}

/** True unless tdd_enforcer is explicitly `{ enabled: false }`. */
export function isTddEnforcerEnabled(input?: TddEnforcerConfigInput | null): boolean {
  return resolveTddEnforcerConfig(input).enabled
}
