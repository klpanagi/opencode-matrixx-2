import type { ConverterBackend } from "../types"
import { MarkitdownBackend } from "./markitdown"

export interface ResolveBackendDeps {
  candidates?: ConverterBackend[]
}

export function resolveBackend(deps: ResolveBackendDeps = {}): ConverterBackend | null {
  const candidates = deps.candidates ?? [new MarkitdownBackend()]
  for (const candidate of candidates) {
    if (candidate.isAvailable()) {
      return candidate
    }
  }
  return null
}

export { allowlistedEnv, MarkitdownBackend } from "./markitdown"
