import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { getOpenCodeConfigDir } from "../../shared/config/opencode-config-dir"
import { writeBackupFile } from "../../shared/io/secure-write"
import { modifyJsoncText } from "../../shared/text/jsonc-edit"
import { detectOrPreferredConfigFile, parseJsoncSafe } from "../../shared/text/jsonc-parser"

export type UpdatePluginEntriesOptions = {
  cwd: string
  path?: string
  local?: boolean
  ensure: string[]
  remove?: string[]
  dryRun: boolean
  backup: boolean
}

export type UpdatePluginEntriesResult = {
  path: string
  entry: string
  changed: boolean
  plugins: string[]
}

export function getOpenCodeConfigPath(): string {
  const dir = getOpenCodeConfigDir({ binary: "opencode" })
  return detectOrPreferredConfigFile(join(dir, "opencode")).path
}

export function isLocalRepoCheckout(dir: string): boolean {
  return existsSync(join(dir, "src", "index.ts")) && existsSync(join(dir, "package.json"))
}

export function resolvePluginEntry(dir: string, opts: { local?: boolean }): string {
  if (opts.local === true) {
    const distEntry = join(dir, "dist", "index.js")
    if (existsSync(distEntry)) return `file://${distEntry}`
    if (existsSync(dir)) return `file://${dir}`
  }
  return "opencode-matrixx-v2"
}

function readExistingPlugins(text: string): string[] {
  const parsed = parseJsoncSafe<{ plugin?: unknown }>(text)
  if (!Array.isArray(parsed.data?.plugin)) return []
  return parsed.data.plugin.filter((entry): entry is string => typeof entry === "string")
}

const LEGACY_PLUGIN_IDS = ["opencode-matrixx", "@klpanagi/opencode-matrixx"]

function isLegacyPluginId(entry: string): boolean {
  const lower = entry.toLowerCase()
  return LEGACY_PLUGIN_IDS.some((id) => lower === id || lower.startsWith(`${id}@`))
}

/** A local `file://` entry for Matrixx that is not the one we are ensuring (or points at nothing). */
function isStaleMatrixxFileEntry(entry: string, ensure: string[]): boolean {
  const lower = entry.toLowerCase()
  if (!lower.startsWith("file://")) return false
  if (ensure.includes(entry)) return false
  if (lower.includes("matrixx")) return true
  return !existsSync(entry.slice("file://".length))
}

function computeNextPlugins(existing: string[], ensure: string[], remove: string[]): string[] {
  const removed = new Set(remove)
  const seen = new Set<string>()
  const next: string[] = []
  for (const entry of existing) {
    if (removed.has(entry) || seen.has(entry)) continue
    if (!ensure.includes(entry) && (isLegacyPluginId(entry) || isStaleMatrixxFileEntry(entry, ensure))) continue
    seen.add(entry)
    next.push(entry)
  }
  for (const entry of ensure) {
    if (seen.has(entry)) continue
    seen.add(entry)
    next.push(entry)
  }
  return next
}

function samePlugins(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((entry, index) => entry === b[index])
}

function writeAtomic(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.tmp.${process.pid}.${Date.now()}`
  writeFileSync(tmp, content)
  renameSync(tmp, path)
}

export async function updatePluginEntries(
  opts: UpdatePluginEntriesOptions,
): Promise<UpdatePluginEntriesResult> {
  const path = opts.path ?? getOpenCodeConfigPath()
  const entry = resolvePluginEntry(opts.cwd, { local: opts.local })

  const fileExists = existsSync(path)
  const original = fileExists ? readFileSync(path, "utf-8") : "{}"
  const existing = readExistingPlugins(original)
  const plugins = computeNextPlugins(existing, opts.ensure, opts.remove ?? [])

  if (!fileExists && plugins.length === 0) {
    return { path, entry, changed: false, plugins }
  }

  const changed = !samePlugins(existing, plugins)
  const content = changed ? modifyJsoncText(original, ["plugin"], plugins) : original

  if (!opts.dryRun && changed) {
    if (opts.backup && fileExists) {
      writeBackupFile(`${path}.bak.${new Date().toISOString().replace(/[:.]/g, "-")}`, original, path)
    }
    writeAtomic(path, content)
  }

  return { path, entry, changed, plugins }
}
