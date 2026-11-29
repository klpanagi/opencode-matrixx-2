import type { ConverterBackend } from "../types"
import { MarkitdownBackend } from "./markitdown"
import { TypescriptBackend } from "./typescript"

export interface ResolveBackendsDeps {
  candidates?: ConverterBackend[]
}

export function resolveBackends(deps: ResolveBackendsDeps = {}): ConverterBackend[] {
  return deps.candidates ?? resolveBackendsForPreference("auto")
}

export { allowlistedEnv, MarkitdownBackend } from "./markitdown"
export { TypescriptBackend } from "./typescript"


export type DocumentBackendPreference = "auto" | "markitdown" | "builtin"

/**
 * Resolves the backend candidate list for a converter preference.
 * - "auto" / undefined: prefer MarkItDown, fall back to the in-process TypeScript backend.
 * - "markitdown": MarkItDown only (conversion fails when uvx is unavailable).
 * - "builtin": in-process TypeScript backend only.
 */
export function resolveBackendsForPreference(
  preference: DocumentBackendPreference = "auto",
): ConverterBackend[] {
  switch (preference) {
    case "builtin":
      return [new TypescriptBackend()]
    case "markitdown":
      return [new MarkitdownBackend()]
    default:
      return [new MarkitdownBackend(), new TypescriptBackend()]
  }
}