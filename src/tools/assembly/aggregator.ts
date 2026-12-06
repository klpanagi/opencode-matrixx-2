import {
  AGREEMENT_WEIGHT,
  CONFIDENCE_HIGH,
  CONFIDENCE_MEDIUM,
  CONFIDENCE_WEIGHT,
  QUORUM_MIN,
} from "./constants"
import type { Aggregation, VoteCluster, VoterResult } from "./types"

const FUZZY_THRESHOLD = 0.8

/** Normalize a canonical answer label for clustering. */
export function normalizeAnswer(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[`"'\u201c\u201d\u2018\u2019]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!,;:]+$/g, "")
    .trim()
}

function tokens(value: string): Set<string> {
  return new Set(value.split(/[^a-z0-9]+/).filter(Boolean))
}

function jaccard(a: string, b: string): number {
  const left = tokens(a)
  const right = tokens(b)
  if (left.size === 0 || right.size === 0) return left.size === right.size ? 1 : 0
  let intersection = 0
  for (const token of left) if (right.has(token)) intersection++
  const union = left.size + right.size - intersection
  return union === 0 ? 0 : intersection / union
}

/**
 * Tokens that flip a verdict's polarity. Contained-label matching refuses to
 * merge when a negation appears only in the longer answer, so "ship" and
 * "do not ship" stay in separate clusters.
 */
const NEGATION_TOKENS = new Set([
  "no",
  "not",
  "never",
  "none",
  "cannot",
  "without",
  "dont",
  "doesnt",
  "didnt",
  "isnt",
  "arent",
  "wasnt",
  "werent",
  "wont",
  "wouldnt",
  "shouldnt",
  "couldnt",
  "cant",
  "reject",
  "rejected",
  "deny",
  "denied",
  "false",
  "incorrect",
  "wrong",
])

function isSubset(small: Set<string>, big: Set<string>): boolean {
  for (const token of small) if (!big.has(token)) return false
  return true
}

/**
 * Containment match: a compact canonical label equals a verbose answer that
 * embeds it. Handles a voter answering with prose while others return the bare
 * verdict (e.g. "391" vs "17 * 23 = 391 ..."), which Jaccard would otherwise
 * split into a spurious dissent.
 *
 * Guarded so a short answer only matches when it is a strict subset of a
 * noticeably longer answer, and never across a polarity flip ("ship" vs
 * "do not ship").
 */
function containmentMatch(a: string, b: string): boolean {
  const ta = tokens(a)
  const tb = tokens(b)
  if (ta.size === 0 || tb.size === 0) return false
  const [small, big] = ta.size <= tb.size ? [ta, tb] : [tb, ta]
  // Equal token sets are already caught by Jaccard; only merge a strict subset.
  if (small.size === big.size) return false
  if (!isSubset(small, big)) return false
  // Require the container to be clearly more verbose (2x tokens) so two
  // comparable-length answers differing by a single word are not force-merged.
  if (big.size < small.size * 2) return false
  // Polarity guard: ignore negations present only in the verbose answer.
  for (const token of big) {
    if (!small.has(token) && NEGATION_TOKENS.has(token)) return false
  }
  return true
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

interface RawCluster {
  answer: string
  norms: string[]
  voters: number[]
}

/**
 * Greedy clustering over normalized, fuzzily-matched answer labels.
 *
 * An entry joins a cluster when it matches any member, not only the first
 * member. Comparing against every member avoids order-dependent under-merging
 * of chains such as A~B and B~C where A and C are not directly similar.
 */
export function clusterAnswers(entries: { index: number; answer: string }[]): VoteCluster[] {
  const clusters: RawCluster[] = []
  for (const entry of entries) {
    const norm = normalizeAnswer(entry.answer) || "(empty)"
    let target = clusters.find((cluster) =>
      cluster.norms.some(
        (member) =>
          member === norm ||
          jaccard(member, norm) >= FUZZY_THRESHOLD ||
          containmentMatch(member, norm),
      ),
    )
    if (!target) {
      target = { answer: entry.answer.trim() || "(empty)", norms: [], voters: [] }
      clusters.push(target)
    }
    target.norms.push(norm)
    target.voters.push(entry.index)
  }
  const total = entries.length || 1
  return clusters
    .map((cluster) => ({
      answer: cluster.answer,
      voters: clipboardSort(cluster.voters),
      share: cluster.voters.length / total,
    }))
    .sort((a, b) => b.voters.length - a.voters.length)
}

function clipboardSort(values: number[]): number[] {
  return [...values].sort((a, b) => a - b)
}

/**
 * Deterministically aggregate structured voter verdicts: plurality over
 * canonical answers, with confidence derived from agreement and the leading
 * voters' self-reported confidence. Failed voters are abstentions.
 *
 * A result without quorum is always labelled low confidence and its score is
 * capped at the medium threshold; a single surviving voter must not present as
 * a high-confidence consensus.
 */
export function aggregateVoters(voters: VoterResult[]): Aggregation {
  const completed = voters.filter((voter) => voter.status === "completed" && voter.verdict)
  // Quorum scales with the number of requested voters: 2 of 5 completing is a
  // partial outage, not a consensus. A simple majority, with a floor of two.
  const quorumRequired = voters.length > 0 ? Math.max(QUORUM_MIN, Math.ceil(voters.length / 2)) : QUORUM_MIN
  if (completed.length === 0) {
    return {
      clusters: [],
      leading: null,
      agreement: 0,
      meanConfidence: 0,
      score: 0,
      confidence: "low",
      completed: 0,
      quorumRequired,
      quorumMet: false,
    }
  }

  const clusters = clusterAnswers(
    completed.map((voter, index) => ({ index, answer: voter.verdict?.answer ?? "" })),
  )
  const leading = clusters[0] ?? null
  const agreement = leading ? leading.share : 0
  const meanConfidence =
    leading && leading.voters.length > 0
      ? leading.voters.reduce(
          (sum, index) => sum + clamp01(completed[index].verdict?.confidence ?? 0),
          0,
        ) / leading.voters.length
      : 0
  const rawScore = AGREEMENT_WEIGHT * agreement + CONFIDENCE_WEIGHT * meanConfidence
  const quorumMet = completed.length >= quorumRequired
  const score = quorumMet ? rawScore : Math.min(rawScore, CONFIDENCE_MEDIUM)
  const confidence: Aggregation["confidence"] = !quorumMet
    ? "low"
    : score >= CONFIDENCE_HIGH
      ? "high"
      : score >= CONFIDENCE_MEDIUM
        ? "medium"
        : "low"

  return {
    clusters,
    leading,
    agreement,
    meanConfidence,
    score,
    confidence,
    completed: completed.length,
    quorumRequired,
    quorumMet,
  }
}

/** Human-readable dissent lines for the non-leading clusters. */
export function dissentingAnswers(aggregation: Aggregation): string[] {
  if (!aggregation.leading) return []
  return aggregation.clusters
    .slice(1)
    .map((cluster) => `${cluster.answer} (${cluster.voters.length}/${aggregation.completed})`)
}

/** Deterministic summary used when narration fails or is unavailable. */
export function deterministicConsensus(aggregation: Aggregation): string {
  if (!aggregation.leading || aggregation.completed === 0) {
    return "No voter produced a usable verdict."
  }
  const lead = aggregation.leading
  const dissent = dissentingAnswers(aggregation)
  const lines = [
    `**Verdict**: ${lead.answer}`,
    `**Agreement**: ${Math.round(aggregation.agreement * 100)}% of ${aggregation.completed} completed voters`,
  ]
  if (dissent.length > 0) lines.push(`**Dissent**: ${dissent.join("; ")}`)
  if (!aggregation.quorumMet) lines.push(`**Note**: quorum was not met (${aggregation.completed}/${aggregation.quorumRequired}); treat this verdict as low confidence.`)
  return lines.join("\n")
}
