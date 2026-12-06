export const DEFAULT_VOTERS = 3
export const DEFAULT_MIN_ROUNDS = 1
export const DEFAULT_MAX_ROUNDS = 2
export const DEFAULT_ESCALATE_BELOW = 0.6
export const DEFAULT_TIMEOUT_MS = 120_000
export const DEFAULT_TOTAL_TIMEOUT_MS = 300_000
export const DEFAULT_MAX_CONCURRENCY = 5
export const VOTER_TIMEOUT_MS = DEFAULT_TIMEOUT_MS
export const SYNTHESIS_TIMEOUT_MS = DEFAULT_TIMEOUT_MS
export const POLL_INTERVAL_MS = 1_000

/** Minimum completed voters required to trust a vote. */
export const QUORUM_MIN = 2

/** Score thresholds mapping the combined agreement/confidence score to a label. */
export const CONFIDENCE_HIGH = 0.75
export const CONFIDENCE_MEDIUM = 0.5

/** Weight of vote agreement vs. mean voter confidence in the combined score. */
export const AGREEMENT_WEIGHT = 0.6
export const CONFIDENCE_WEIGHT = 0.4

/** Maximum number of cached assembly runs kept in memory. */
export const CACHE_MAX_ENTRIES = 200
