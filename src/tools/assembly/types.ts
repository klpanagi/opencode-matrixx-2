import { z } from "zod"

/** How voters and rounds compose into a verdict. */
export const AssemblyModeSchema = z.enum(["consensus", "debate", "critique"])
export type AssemblyMode = z.infer<typeof AssemblyModeSchema>

/** Validated arguments accepted by the assembly tool. */
export const AssemblyArgsSchema = z.object({
  question: z.string().min(1),
  voters: z.number().int().min(2).max(5).optional(),
  rounds: z.number().int().min(1).max(3).optional(),
  mode: AssemblyModeSchema.optional(),
  models: z.array(z.string().min(3)).min(2).optional(),
  synthesizer: z.string().min(3).optional(),
  budget_ms: z.number().int().min(5_000).max(900_000).optional(),
})

export type AssemblyArgs = z.infer<typeof AssemblyArgsSchema>

export interface ProviderModel {
  providerID: string
  modelID: string
}

/**
 * Structured output every voter must return. `answer` is a short canonical
 * label used for deterministic clustering; the prose lives in `keyPoints`.
 */
export interface VoterVerdict {
  answer: string
  confidence: number
  keyPoints: string[]
  assumptions: string[]
  caveats: string[]
}

export interface VoterResult {
  voterIndex: number
  /** Internal only: never surfaced in the consensus text. */
  modelLabel: string
  status: "completed" | "error" | "timeout"
  verdict?: VoterVerdict
  narrative?: string
  error?: string
}

export interface VoteCluster {
  /** Canonical label shared by the cluster. */
  answer: string
  /** Indices into the completed-voter list. */
  voters: number[]
  /** Fraction of completed voters in this cluster (0-1). */
  share: number
}

/** Deterministic aggregation of structured voter verdicts. */
export interface Aggregation {
  clusters: VoteCluster[]
  leading: VoteCluster | null
  /** Share of completed voters supporting the leading answer (0-1). */
  agreement: number
  /** Mean confidence of voters in the leading cluster (0-1). */
  meanConfidence: number
  /** Combined score (0-1). */
  score: number
  confidence: "high" | "medium" | "low"
  completed: number
  /** Completed voters required for a trustworthy result. */
  quorumRequired: number
  quorumMet: boolean
}

export interface SynthesisResult {
  round: number
  /** Narrated consensus. Never decides the verdict. */
  consensus: string
  confidence: "high" | "medium" | "low"
  score: number
  disagreements: string[]
  aggregation: Aggregation
}
