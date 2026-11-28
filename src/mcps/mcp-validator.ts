export interface McpCreationFailure {
  name: string
  error: string
}

export type McpValidationResult = { ok: true } | { ok: false; error: string }

export { isCommandAvailable } from "../shared/runtime/command-available"
