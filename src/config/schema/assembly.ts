import { z } from "zod"

/** A provider/model pair used by assembly voters or the synthesizer. */
export const AssemblyProviderSchema = z.object({
  providerID: z.string().min(1),
  modelID: z.string().min(1),
})

/** Optional content-addressed cache for assembly results. */
export const AssemblyCacheConfigSchema = z.object({
  enabled: z.boolean().default(false),
  ttl_ms: z.number().int().min(1_000).max(86_400_000).default(300_000),
})

/**
 * Assembly tool — multi-model consensus configuration.
 *
 * The tool only registers when it is enabled AND `providers` can satisfy
 * `default_voters` (distinct providers unless relaxed) AND `synthesizer` is
 * configured. There are no built-in model defaults: voters
 * and the synthesizer are chosen explicitly so a run never silently falls
 * back to models the user does not have.
 */
export const AssemblyConfigSchema = z.object({
  /** Enable the assembly tool (default: true). Requires providers + synthesizer. */
  enabled: z.boolean().default(true),
  /** Voter provider/model pairs (config only; must satisfy `default_voters`). */
  providers: z.array(AssemblyProviderSchema).optional(),
  /** Model that narrates the deterministic vote (config only; required to register). */
  synthesizer: AssemblyProviderSchema.optional(),
  /** Default number of voters (2-5). */
  default_voters: z.number().int().min(2).max(5).default(3),
  /** Minimum rounds always executed (1-3). A single round is the default. */
  default_rounds: z.number().int().min(1).max(3).default(1),
  /** Hard cap for disagreement-driven escalation (1-3). */
  max_rounds: z.number().int().min(1).max(3).default(2),
  /** Escalate to another debate round when agreement falls below this ratio. */
  escalate_below: z.number().min(0).max(1).default(0.6),
  /** Maximum wait time per voter in ms. */
  timeout_ms: z.number().int().min(10_000).max(300_000).default(120_000),
  /** Maximum total wall-clock time for one assembly run in ms. */
  total_timeout_ms: z.number().int().min(10_000).max(900_000).default(300_000),
  /** Maximum voter sessions spawned concurrently. */
  max_concurrency: z.number().int().min(1).max(5).default(5),
  /** Prefer voters from distinct provider IDs. */
  require_distinct_providers: z.boolean().default(true),
  /** Create voter sessions with write/bash/task/subagent/assembly denied. */
  read_only_voters: z.boolean().default(true),
  /** Optional result cache. */
  cache: AssemblyCacheConfigSchema.optional(),
})

export type AssemblyProvider = z.infer<typeof AssemblyProviderSchema>
export type AssemblyConfig = z.infer<typeof AssemblyConfigSchema>
