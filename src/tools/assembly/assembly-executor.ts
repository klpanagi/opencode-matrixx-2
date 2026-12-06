import type { AssemblyConfig } from "../../config/schema/assembly"
import type { NativeSubagentClient } from "../../shared/session/native-subagent"
import { aggregateVoters, dissentingAnswers } from "./aggregator"
import { assemblyCacheKey, cacheDelete, cacheGet, cacheSet } from "./cache"
import {
  DEFAULT_ESCALATE_BELOW,
  DEFAULT_MAX_ROUNDS,
  DEFAULT_MIN_ROUNDS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_TOTAL_TIMEOUT_MS,
  DEFAULT_VOTERS,
} from "./constants"
import { selectProviders, selectSynthesizer } from "./provider-selector"
import { narrateConsensus } from "./synthesizer"
import type { AssemblyArgs, AssemblyMode, SynthesisResult, VoterResult } from "./types"
import { type PeerAnswer, spawnVoters } from "./voter-spawner"

export interface AssemblyExecutorInput {
  client: NativeSubagentClient
  args: AssemblyArgs
  config: AssemblyConfig | undefined
  sessionID: string
  signal?: AbortSignal
  timeouts?: { timeoutMs?: number; pollIntervalMs?: number; totalTimeoutMs?: number }
}

export interface AssemblyMetadata {
  mode: AssemblyMode
  voters: number
  completed: number
  rounds: number
  agreement: number
  score: number
  confidence: "high" | "medium" | "low"
  quorumRequired: number
  quorumMet: boolean
  cached: boolean
}

export interface AssemblyOutput {
  question: string
  mode: AssemblyMode
  voters: VoterResult[]
  rounds: SynthesisResult[]
  finalConsensus: string
  metadata: AssemblyMetadata
}

/** Run one assembly: deterministic vote, conditional escalation, narrated result. */
export async function executeAssembly(input: AssemblyExecutorInput): Promise<AssemblyOutput> {
  const { client, args, config, sessionID } = input
  const mode: AssemblyMode = args.mode ?? "consensus"

  const voterCount = args.voters ?? config?.default_voters ?? DEFAULT_VOTERS
  const providers = selectProviders(voterCount, args.models, config)
  const synthesizer = selectSynthesizer(args.synthesizer, config)

  const minRounds = config?.default_rounds ?? DEFAULT_MIN_ROUNDS
  const hardCap = clampRounds(args.rounds ?? config?.max_rounds ?? DEFAULT_MAX_ROUNDS)
  const minimumRounds = Math.min(minRounds, hardCap)
  const escalateBelow = config?.escalate_below ?? DEFAULT_ESCALATE_BELOW
  const perVoterTimeout = input.timeouts?.timeoutMs ?? config?.timeout_ms ?? DEFAULT_TIMEOUT_MS
  const totalBudget = args.budget_ms ?? input.timeouts?.totalTimeoutMs ?? config?.total_timeout_ms ?? DEFAULT_TOTAL_TIMEOUT_MS
  const budgetDeadline = Date.now() + totalBudget

  const cacheConfig = config?.cache
  const cacheKey = assemblyCacheKey({
    question: args.question,
    mode,
    models: providers.map((model) => `${model.providerID}:${model.modelID}`),
    synthesizer: `${synthesizer.providerID}:${synthesizer.modelID}`,
    rounds: hardCap,
    minimumRounds,
    escalateBelow,
    readOnly: config?.read_only_voters !== false,
    timeoutMs: perVoterTimeout,
    totalBudget,
  })
  if (cacheConfig?.enabled) {
    const hit = cacheGet(cacheKey)
    if (hit) {
      try {
        const parsed = JSON.parse(hit) as AssemblyOutput
        return { ...parsed, metadata: { ...parsed.metadata, cached: true } }
      } catch {
        cacheDelete(cacheKey)
      }
    }
  }

  let voters: VoterResult[] = []
  let aggregation = aggregateVoters(voters)
  const rounds: SynthesisResult[] = []

  for (let round = 1; round <= hardCap; round++) {
    if (Date.now() >= budgetDeadline) break

    const peerAnswers = round > 1 ? collectPeers(voters) : undefined
    voters = await spawnVoters(client, args.question, providers, sessionID, {
      timeoutMs: perVoterTimeout,
      totalDeadline: budgetDeadline,
      pollIntervalMs: input.timeouts?.pollIntervalMs,
      maxConcurrency: config?.max_concurrency,
      signal: input.signal,
      readOnly: config?.read_only_voters !== false,
      mode,
      round,
      peerAnswers,
    })

    aggregation = aggregateVoters(voters)

    const consensus = await narrateConsensus(
      client,
      args.question,
      voters,
      aggregation,
      synthesizer,
      round,
      sessionID,
      {
        timeoutMs: perVoterTimeout,
        totalDeadline: budgetDeadline,
        pollIntervalMs: input.timeouts?.pollIntervalMs,
        signal: input.signal,
      },
    )

    rounds.push({
      round,
      consensus,
      confidence: aggregation.confidence,
      score: aggregation.score,
      disagreements: dissentingAnswers(aggregation),
      aggregation,
    })

    const disagreement = aggregation.agreement < escalateBelow
    const mustRunMinimum = round < minimumRounds
    const shouldEscalate = round < hardCap && (disagreement || !aggregation.quorumMet)
    if (!mustRunMinimum && !shouldEscalate) break
  }

  const final = rounds[rounds.length - 1]
  const finalConsensus = formatFinalConsensus(args.question, mode, final, voters)

  const output: AssemblyOutput = {
    question: args.question,
    mode,
    voters,
    rounds,
    finalConsensus,
    metadata: {
      mode,
      voters: providers.length,
      completed: aggregation.completed,
      rounds: rounds.length,
      agreement: aggregation.agreement,
      score: aggregation.score,
      confidence: aggregation.confidence,
      quorumRequired: aggregation.quorumRequired,
      quorumMet: aggregation.quorumMet,
      cached: false,
    },
  }

  // Never cache an outage or a result that failed quorum: a transient provider
  // failure must not be served as a result for the whole TTL.
  if (cacheConfig?.enabled && aggregation.quorumMet) {
    cacheSet(cacheKey, JSON.stringify(output), cacheConfig.ttl_ms)
  }

  return output
}

function clampRounds(value: number): number {
  return Math.min(3, Math.max(1, Math.trunc(value)))
}

function collectPeers(voters: VoterResult[]): PeerAnswer[] {
  return voters
    .filter((voter) => voter.status === "completed" && voter.verdict)
    .map((voter) => ({
      voterIndex: voter.voterIndex,
      answer: voter.verdict?.answer ?? "",
      summary: (voter.verdict?.keyPoints ?? []).slice(0, 2).join("; "),
    }))
}

function formatFinalConsensus(
  question: string,
  mode: AssemblyMode,
  final: SynthesisResult | undefined,
  voters: VoterResult[],
): string {
  if (!final) {
    return [
      "# Assembly Result",
      "",
      `**Question**: ${question}`,
      "**Verdict**: unavailable (no round completed within budget)",
    ].join("\n")
  }

  const aggregation = final.aggregation
  const lines = [
    "# Assembly Result",
    "",
    `**Question**: ${question}`,
    `**Mode**: ${mode}`,
    `**Verdict**: ${aggregation.leading?.answer ?? "no verdict"}`,
    `**Confidence**: ${final.confidence} (score ${final.score.toFixed(2)})`,
    `**Agreement**: ${Math.round(aggregation.agreement * 100)}% of ${aggregation.completed} completed voter(s)`,
    `**Quorum**: ${aggregation.quorumMet ? "met" : "NOT met"} (${aggregation.completed}/${aggregation.quorumRequired} required)`,
  ]

  if (aggregation.clusters.length > 1) {
    lines.push("", "## Vote breakdown")
    for (const cluster of aggregation.clusters) {
      lines.push(`- ${cluster.answer} — ${cluster.voters.length}/${aggregation.completed}`)
    }
  }

  lines.push("", "## Consensus", "", final.consensus)

  if (final.disagreements.length > 0) {
    lines.push("", "## Disagreements")
    for (const disagreement of final.disagreements) lines.push(`- ${disagreement}`)
  }

  const abstentions = voters.filter((voter) => voter.status !== "completed")
  if (abstentions.length > 0) {
    lines.push("", "## Abstentions")
    for (const voter of abstentions) {
      lines.push(`- Voter ${voter.voterIndex + 1} (${voter.status}): ${voter.error ?? "no verdict"}`)
    }
  }

  return lines.join("\n")
}
