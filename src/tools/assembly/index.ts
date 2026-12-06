/** assembly barrel: explicit named re-exports of local modules only. */
export {
  aggregateVoters,
  clusterAnswers,
  deterministicConsensus,
  dissentingAnswers,
  normalizeAnswer,
} from "./aggregator"
export {
  type AssemblyExecutorInput,
  type AssemblyMetadata,
  type AssemblyOutput,
  executeAssembly,
} from "./assembly-executor"
export { _resetAssemblyCacheForTesting, cacheClear, cacheGet, cacheSet } from "./cache"
export {
  CONFIDENCE_HIGH,
  CONFIDENCE_MEDIUM,
  DEFAULT_ESCALATE_BELOW,
  DEFAULT_MAX_ROUNDS,
  DEFAULT_MIN_ROUNDS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_TOTAL_TIMEOUT_MS,
  DEFAULT_VOTERS,
  POLL_INTERVAL_MS,
  QUORUM_MIN,
  VOTER_TIMEOUT_MS,
} from "./constants"
export {
  AssemblyConfigError,
  isAssemblyReady,
  parseModelRef,
  selectProviders,
  selectSynthesizer,
} from "./provider-selector"
export { narrateConsensus } from "./synthesizer"
export {
  TOOL_DESCRIPTION,
} from "./tool-description"
export {
  type AssemblyToolOptions,
  createAssemblyTool,
} from "./tools"
export {
  type Aggregation,
  type AssemblyArgs,
  AssemblyArgsSchema,
  type AssemblyMode,
  AssemblyModeSchema,
  type ProviderModel,
  type SynthesisResult,
  type VoteCluster,
  type VoterResult,
  type VoterVerdict,
} from "./types"
export { type PeerAnswer, parseVoterVerdict, spawnVoters } from "./voter-spawner"
