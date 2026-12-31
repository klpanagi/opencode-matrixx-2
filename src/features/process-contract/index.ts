/**
 * Process Contract — barrel
 */
export {
  getActiveProcessConfig,
  resetActiveProcessConfig,
  resolveActiveProcessConfig,
  setActiveProcessConfig,
} from "./active-process"
export {
  GATE_IDS,
  type GateId,
  PROCESS_MODE_IDS,
  PROCESS_STAGES,
  type ProcessModeId,
  type ProcessStage,
} from "./constants"
export {
  DEFAULT_DOD_COMMANDS,
  DEFAULT_REQUIRE_LSP_CLEAN,
  DOD_DESCRIPTION,
  type ResolvedDefinitionOfDone,
  resolveDefinitionOfDone,
} from "./definition-of-done"
export { type DodTemplateSnippet, resolveDodTemplateSnippet } from "./dod-template-snippet"
export { COMMAND_MODE_MAP, getProcessMode, MODE_REGISTRY, orderedSubset } from "./registry"
export type { GateOverride, GateOverrideAction, ProcessMode } from "./types"
