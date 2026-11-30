import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { getOpenCodeConfigDir } from "../../shared/config/opencode-config-dir"
import { modifyJsoncText } from "../../shared/text/jsonc-edit"
import { detectConfigFile, parseJsoncSafe } from "../../shared/text/jsonc-parser"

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
  return detectConfigFile(join(dir, "opencode")).path
}

export function isLocalRepoCheckout(dir: string): boolean {
  return existsSync(join(dir, "src", "index.ts")) && existsSync(join(dir, "package.json"))
}

export function resolvePluginEntry(dir: string, opts: { local?: boolean }): string {
  const looksLocal = opts.local || isLocalRepoCheckout(dir)
  if (looksLocal) {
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

function computeNextPlugins(existing: string[], ensure: string[], remove: string[]): string[] {
  const removed = new Set(remove)
  const seen = new Set<string>()
  const next: string[] = []
  for (const entry of existing) {
    if (removed.has(entry) || seen.has(entry)) continue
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

  const content = modifyJsoncText(original, ["plugin"], plugins)
  const changed = content !== original

  if (!opts.dryRun && changed) {
    if (opts.backup && fileExists) {
      writeFileSync(`${path}.bak.${new Date().toISOString().replace(/[:.]/g, "-")}`, original)
    }
    writeAtomic(path, content)
  }

  return { path, entry, changed, plugins }
}
