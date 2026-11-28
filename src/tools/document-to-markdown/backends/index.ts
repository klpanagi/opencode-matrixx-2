import type { ConverterBackend } from "../types"
import { MarkitdownBackend } from "./markitdown"
import { TypescriptBackend } from "./typescript"

export interface ResolveBackendsDeps {
  candidates?: ConverterBackend[]
}

export function resolveBackends(deps: ResolveBackendsDeps = {}): ConverterBackend[] {
  return deps.candidates ?? [new TypescriptBackend(), new MarkitdownBackend()]
}

export { allowlistedEnv, MarkitdownBackend } from "./markitdown"
export { TypescriptBackend } from "./typescript"
