/**
 * Definition of Done
 *
 * Single source for the default verification command list and the
 * definition-of-done pipeline description shared by skills and prompts.
 */
import {
  type ProcessConfig,
  type ProcessConfigInput,
  resolveProcessConfig,
} from "../../config/schema/process"

/** Default definition-of-done command list. */
export const DEFAULT_DOD_COMMANDS: string[] = ["bun run test"]

/** Default requirement for clean lsp_diagnostics before completion. */
export const DEFAULT_REQUIRE_LSP_CLEAN = true

/** Resolved definition-of-done settings. */
export interface ResolvedDefinitionOfDone {
  /** Commands that form the definition-of-done gate. */
  commands: string[]
  /** Whether completion requires clean lsp_diagnostics. */
  requireLspClean: boolean
}

/**
 * Resolve the effective definition of done from process config.
 * Absent, null, or partial input falls back to the built-in defaults.
 */
export function resolveDefinitionOfDone(
  processConfig?: ProcessConfigInput | ProcessConfig | null,
): ResolvedDefinitionOfDone {
  const { definition_of_done } = resolveProcessConfig(processConfig)
  return {
    commands: definition_of_done.commands,
    requireLspClean: definition_of_done.require_lsp_clean,
  }
}

/** Full definition-of-done pipeline as executed by `script/run-ci.sh`. */
export const DOD_DESCRIPTION =
  "Definition of done pipeline (per script/run-ci.sh): install dependencies (`bun install`), typecheck (`bun run typecheck`), lint (`bun run lint`), isolated mock-heavy tests (entries in `script/mock-heavy-list.txt`), remaining tests (`find tests script -name '*.test.ts'` excluding the mock-heavy list), build (`bun run build`), and verify build output (`dist/index.js` + `dist/index.d.ts`)."
