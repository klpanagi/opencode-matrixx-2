import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { getOpenCodeCacheDir } from "../config/data-path"

/** Canonical default — hook, constants, and schema must all agree on this. */
export const CONTEXT_MODE_DEFAULT_BLOCKED_TOOLS = ["grep", "glob", "webfetch"] as const

export interface ContextModeEnforcement {
  enabled: boolean
  enforce: boolean
  blockedTools: string[]
}

export interface ContextModeConfigInput {
  enabled?: boolean
  enforce?: boolean
  blocked_tools?: string[]
}

/**
 * Single source of truth for context-mode enforcement state.
 * Both the context-mode-enforcer hook (block decision) and the agent prompt
 * builders (guidance text) derive from this — prompt and hook can never
 * disagree because they read the same resolved flags.
 */
export function resolveContextModeEnforcement(
  contextMode: ContextModeConfigInput | undefined,
): ContextModeEnforcement {
  const lowered = (contextMode?.blocked_tools ?? [...CONTEXT_MODE_DEFAULT_BLOCKED_TOOLS]).map((t) =>
    t.toLowerCase(),
  )
  // OPTION A (bash/shell alias expansion): OpenCode V2 renamed the shell tool
  // `bash` -> `shell`, but V1 user configs still list `bash`. Expand the
  // internal set so that if EITHER spelling is present, BOTH are gated. This
  // keeps every existing `.has("bash")` / `.includes("bash")` check shape
  // working unchanged while also gating the V2 `shell` effective tool name.
  // Defaults ([grep, glob, webfetch]) contain neither spelling — unchanged.
  const blockedTools =
    lowered.includes("bash") || lowered.includes("shell")
      ? [...new Set([...lowered, "bash", "shell"])]
      : lowered
  return {
    enabled: contextMode?.enabled ?? true,
    enforce: contextMode?.enforce ?? false,
    blockedTools,
  }
}

/** Exact tool-name match for the raw search tools (mirrors the hook's check). */
export function hasGrepGlobToolNames(toolNames: readonly string[]): boolean {
  return toolNames.some((n) => n === "grep" || n === "glob")
}

/**
 * Whether agent prompts may advertise a grep/glob fallback.
 * Usable = registered AND not blocked. Under enforce:true the hook throws on
 * grep/glob, so the prompt must never offer them — it must name the working
 * substitute (ctx_batch / ctx_execute running `rg`) instead.
 */
export function resolveGrepGlobUsable(toolNames: readonly string[], contextMode?: ContextModeConfigInput): boolean {
  if (!hasGrepGlobToolNames(toolNames)) return false
  const cfg = contextMode !== undefined ? contextMode : _contextModeForPrompts
  return !willBlockGrepGlob(cfg)
}

type ContextModeDisciplineInfo = { path: string | null; version: string | null }

let _disciplinePathOverride: string | null | undefined
let _contextModeForPrompts: ContextModeConfigInput | undefined
let _ctxToolsOverride: boolean | null = null
/**
 * Process-stable memo for the discipline resolution. The resolved path and
 * version cannot change while the process runs, so the discovery walk and the
 * version read are paid once. The testing seams below clear it whenever the
 * resolved input changes.
 */
let _disciplineInfoMemo: ContextModeDisciplineInfo | null = null
/** Per-input memo for the package-root walk (same process-stable reasoning). */
const _disciplineRootMemo = new Map<string, string | null>()

export function _setDisciplinePathForTesting(p: string | null | undefined): void {
  _disciplinePathOverride = p
  _disciplineInfoMemo = null
  _disciplineRootMemo.clear()
}

export function _setCtxToolsForTesting(present: boolean | null): void {
  _ctxToolsOverride = present
}

export function setContextModeForPrompts(contextMode: ContextModeConfigInput | undefined): void {
  _contextModeForPrompts = contextMode
}

export function getContextModeForPrompts(): ContextModeConfigInput | undefined {
  return _contextModeForPrompts
}

export function _resetContextModeEnforcementForTesting(): void {
  _disciplinePathOverride = undefined
  _contextModeForPrompts = undefined
  _ctxToolsOverride = null
  _disciplineInfoMemo = null
  _disciplineRootMemo.clear()
}

export function willBlockGrepGlob(contextMode: ContextModeConfigInput | undefined): boolean {
  const { enforce, blockedTools } = resolveContextModeEnforcement(contextMode)
  if (!enforce) return false
  if (!(blockedTools.includes("grep") || blockedTools.includes("glob"))) return false
  return hasWorkingSubstitute()
}

/**
 * Whether webfetch must be blocked via a synthesized permission rule. Mirrors
 * the grep/glob predicate's fail-open posture: only true when context-mode is
 * enabled, enforced, gates webfetch, a working substitute exists, and the ctx
 * tools are actually available.
 */
export function shouldBlockWebfetchViaPermission(
  contextMode: ContextModeConfigInput | undefined,
): boolean {
  const { enabled, enforce, blockedTools } = resolveContextModeEnforcement(contextMode)
  if (!enabled || !enforce) return false
  if (!blockedTools.includes("webfetch")) return false
  return hasWorkingSubstitute() && isCtxToolsAvailable()
}

export function resolveContextModeDisciplinePath(): string | null {
  return resolveContextModeDisciplineInfo().path
}

const contextModeRequire = createRequire(import.meta.url)

/**
 * Walk up from a resolved file inside the context-mode package until a
 * directory containing a package.json with `"name": "context-mode"` is
 * found. Returns that directory, or null when no matching root exists.
 * Pure and unit-testable - every filesystem failure returns null (fail-open).
 * Memoized per input path: a resolved package root cannot change at runtime.
 */
export function deriveContextModeRootFromFile(resolvedFilePath: string): string | null {
  const cached = _disciplineRootMemo.get(resolvedFilePath)
  if (cached !== undefined) return cached
  const root = walkToContextModeRoot(resolvedFilePath)
  _disciplineRootMemo.set(resolvedFilePath, root)
  return root
}

function walkToContextModeRoot(resolvedFilePath: string): string | null {
  try {
    let dir = dirname(resolvedFilePath)
    while (true) {
      try {
        const raw = readFileSync(join(dir, "package.json"), "utf-8")
        const pkg = JSON.parse(raw) as { name?: unknown }
        if (pkg && pkg.name === "context-mode") return dir
      } catch {}
      const parent = dirname(dir)
      if (parent === dir) return null
      dir = parent
    }
  } catch {
    return null
  }
}

function readContextModeVersion(packageRoot: string | null): string | null {
  if (packageRoot === null) return null
  try {
    const raw = readFileSync(join(packageRoot, "package.json"), "utf-8")
    const pkg = JSON.parse(raw) as { version?: unknown }
    return typeof pkg.version === "string" ? pkg.version : null
  } catch {
    return null
  }
}

function resolveDisciplineCandidate(): { path: string; root: string | null } | null {
  try {
    const resolved = contextModeRequire.resolve("context-mode/configs/opencode/AGENTS.md")
    if (existsSync(resolved)) return { path: resolved, root: deriveContextModeRootFromFile(resolved) }
  } catch {}
  try {
    const entry = contextModeRequire.resolve("context-mode")
    const root = deriveContextModeRootFromFile(entry)
    if (root !== null) {
      const p = join(root, "configs/opencode/AGENTS.md")
      if (existsSync(p)) return { path: p, root }
    }
  } catch {}
  try {
    const cacheDir = getOpenCodeCacheDir()
    const p = join(cacheDir, "packages/context-mode@latest/node_modules/context-mode/configs/opencode/AGENTS.md")
    if (existsSync(p)) return { path: p, root: deriveContextModeRootFromFile(p) }
  } catch {}
  try {
    const base = process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache")
    const p = join(base, "opencode/packages/context-mode@latest/node_modules/context-mode/configs/opencode/AGENTS.md")
    if (existsSync(p)) return { path: p, root: deriveContextModeRootFromFile(p) }
  } catch {}
  try {
    const p2 = join(homedir(), ".cache/opencode/packages/context-mode@latest/node_modules/context-mode/configs/opencode/AGENTS.md")
    if (existsSync(p2)) return { path: p2, root: deriveContextModeRootFromFile(p2) }
  } catch {}
  return null
}

export function resolveContextModeDisciplineInfo(): { path: string | null; version: string | null } {
  if (_disciplineInfoMemo !== null) {
    return { path: _disciplineInfoMemo.path, version: _disciplineInfoMemo.version }
  }
  const info = computeContextModeDisciplineInfo()
  _disciplineInfoMemo = info
  return { path: info.path, version: info.version }
}

function computeContextModeDisciplineInfo(): ContextModeDisciplineInfo {
  if (_disciplinePathOverride !== undefined) {
    if (_disciplinePathOverride === null) return { path: null, version: null }
    return {
      path: _disciplinePathOverride,
      version: readContextModeVersion(deriveContextModeRootFromFile(_disciplinePathOverride)),
    }
  }
  const found = resolveDisciplineCandidate()
  if (found === null) return { path: null, version: null }
  return { path: found.path, version: readContextModeVersion(found.root) }
}

export function hasWorkingSubstitute(): boolean {
  return resolveContextModeDisciplinePath() !== null
}

/**
 * SINGLE-OWNER predicate for ctx-tool presence.
 * Fail-open (locked Phase-2 decision, honoring the committed
 * ctx-absent-blocked RED suite): available only when the discipline path
 * resolves AND a context_mode config is present and enabled; every other
 * state defaults to false so the hook's warn-only fallback path stays
 * reachable exactly as today. Tests force either outcome via
 * `_setCtxToolsForTesting`.
 */
export function isCtxToolsAvailable(): boolean {
  if (_ctxToolsOverride !== null) return _ctxToolsOverride
  if (!hasWorkingSubstitute()) return false
  if (_contextModeForPrompts === undefined) return false
  return _contextModeForPrompts.enabled !== false
}

/** Alias kept for prompt-builder readability — same single owner. */
export function hasCtxToolsForPrompts(): boolean {
  return isCtxToolsAvailable()
}
