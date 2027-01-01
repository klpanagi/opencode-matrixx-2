import { readdirSync, readFileSync } from "node:fs"
import { dirname, extname, isAbsolute, join, relative, sep } from "node:path"
import ignore from "ignore"

import {
  CODE_GRAPH_DEFAULT_MAX_FILES,
  CODE_GRAPH_LANGUAGE_EXTENSIONS,
  CODE_GRAPH_SKIP_DIRS,
} from "./constants"
import type { CodeGraphLanguage } from "./types"

export interface EnumerationOptions {
  /** Output path for the persisted graph (absolute or relative to the workspace root). */
  output?: string
  /** Upper bound on collected files; defaults to CODE_GRAPH_DEFAULT_MAX_FILES. */
  maxFiles?: number
  /** Restrict enumeration to a subset of shipped languages; omitted = all shipped languages. */
  languages?: CodeGraphLanguage[]
}

export interface EnumerationResult {
  /** Collected files, relative to the workspace root, using POSIX separators. */
  files: string[]
  /** True when a matching candidate was dropped because max_files was reached. */
  truncated: boolean
}

interface IgnoreRuleSet {
  base: string
  matcher: ReturnType<typeof ignore>
}

function isSkippedDirName(name: string): boolean {
  return (CODE_GRAPH_SKIP_DIRS as readonly string[]).includes(name)
}

function languageForFile(relativePath: string): CodeGraphLanguage | null {
  const ext = extname(relativePath).slice(1).toLowerCase()
  if (!ext) return null
  return CODE_GRAPH_LANGUAGE_EXTENSIONS[ext] ?? null
}

function toPosix(path: string): string {
  return sep === "/" ? path : path.split(sep).join("/")
}

function resolveOutputRelative(root: string, output: string | undefined): string | null {
  if (!output) return null
  const absolute = isAbsolute(output) ? output : join(root, output)
  const rel = relative(root, absolute)
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`)) return null
  return toPosix(rel)
}

function isUnusableIgnoreFileError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code
  return code === "ENOENT" || code === "ENOTDIR" || code === "EISDIR"
}

function loadIgnoreRuleSets(dir: string, relDir: string): IgnoreRuleSet | null {
  const gitignorePath = join(dir, ".gitignore")
  let rules: string
  try {
    rules = readFileSync(gitignorePath, "utf8")
  } catch (error) {
    if (isUnusableIgnoreFileError(error)) return null
    throw error
  }
  if (!rules.trim()) return null
  return { base: relDir, matcher: ignore().add(rules) }
}

function isIgnoredByRuleSets(ruleSets: IgnoreRuleSet[], relativePath: string, isDir: boolean): boolean {
  for (const { base, matcher } of ruleSets) {
    if (base && !relativePath.startsWith(`${base}/`)) continue
    const relToBase = base ? relativePath.slice(base.length + 1) : relativePath
    if (!relToBase) continue
    if (matcher.ignores(relToBase)) return true
    if (isDir && matcher.ignores(`${relToBase}/`)) return true
  }
  return false
}

function enumerateSourceFiles(root: string, options: EnumerationOptions = {}): EnumerationResult {
  const maxFiles = options.maxFiles ?? CODE_GRAPH_DEFAULT_MAX_FILES
  const languages = options.languages
  const outputRel = resolveOutputRelative(root, options.output)
  const outputDirRel = outputRel ? dirname(outputRel) : null

  const collected: string[] = []
  let truncated = false

  type PendingDir = { abs: string; rel: string; ruleSets: IgnoreRuleSet[] }
  const pending: PendingDir[] = [{ abs: root, rel: "", ruleSets: [] }]

  while (pending.length > 0) {
    const current = pending.pop()
    if (!current) break
    const { abs, rel } = current

    const activeRuleSets = [...current.ruleSets]
    const dirRuleSet = loadIgnoreRuleSets(abs, rel)
    if (dirRuleSet) activeRuleSets.push(dirRuleSet)

    const entries = readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))

    for (const entry of entries) {
      const entryRel = rel === "" ? entry.name : `${rel}/${entry.name}`
      const entryAbs = join(abs, entry.name)

      if (entry.isSymbolicLink()) continue

      if (entry.isDirectory()) {
        if (isSkippedDirName(entry.name)) continue
        if (isIgnoredByRuleSets(activeRuleSets, entryRel, true)) continue
        if (outputDirRel && outputDirRel !== "." && outputDirRel === entryRel) continue
        pending.push({ abs: entryAbs, rel: entryRel, ruleSets: activeRuleSets })
        continue
      }

      if (!entry.isFile()) continue
      if (isIgnoredByRuleSets(activeRuleSets, entryRel, false)) continue
      if (outputRel && entryRel === outputRel) continue

      const language = languageForFile(entryRel)
      if (!language) continue
      if (languages && !languages.includes(language)) continue

      if (collected.length >= maxFiles) {
        truncated = true
        break
      }
      collected.push(entryRel)
    }

    if (truncated) break
  }

  return { files: collected, truncated }
}

export { enumerateSourceFiles, isSkippedDirName, languageForFile }
