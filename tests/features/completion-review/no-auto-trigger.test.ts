/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { readFileSync, readdirSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"

const REPO_ROOT = resolve(import.meta.dir, "../../..")
const SRC = join(REPO_ROOT, "src")
const FEATURE = join(SRC, "features/completion-review")
const ALLOWED_IMPORTERS = [
  "features/builtin-commands/templates/completion-review.ts",
  "tools/completion-review/tools.ts",
  "tools/completion-review/types.ts",
]
const REGISTRATION_FILE = "plugin/tool/tool-catalog.ts"

/** Directories an automatic trigger could plausibly hide in. Zero hits required. */
const AUTOMATION_DIRS = ["hooks", "plugin/handlers", "plugin"]

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, acc)
    else if (entry.isFile() && full.endsWith(".ts") && !full.endsWith(".test.ts")) acc.push(full)
  }
  return acc
}

/** Every relative import specifier in a source file, as written. */
function importsOf(file: string): string[] {
  const source = readFileSync(file, "utf-8")
  const specifiers: string[] = []
  const patterns = [
    /from\s+"(\.[^"]*)"/g,
    /import\s*\(\s*"(\.[^"]*)"\s*\)/g,
    /require\(\s*"(\.[^"]*)"\s*\)/g,
  ]
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      if (match[1] !== undefined) specifiers.push(match[1])
    }
  }
  return specifiers
}

/**
 * Walk the whole module graph from `src/` and collect every file OUTSIDE
 * `features/completion-review/` that imports something INSIDE it.
 *
 * This walks the graph rather than grepping for the directory name, because the
 * modules inside the feature legitimately reference it — a
 * `--files-with-matches` assertion would therefore return five or more correct
 * hits and prove nothing about AUTOMATION.
 */
function importersOutsideFeature(): string[] {
  const importers = new Set<string>()
  for (const file of walk(SRC)) {
    if (file.startsWith(FEATURE)) continue
    for (const specifier of importsOf(file)) {
      if (!resolve(dirname(file), specifier).startsWith(FEATURE + sep)) continue
      importers.add(relative(SRC, file))
    }
  }
  return [...importers].sort()
}

describe("locked decision #3 — the review is unreachable from automation", () => {
  test("the ONLY importers of completion-review/** outside it are the command template and explicit tool", () => {
    //#given the whole src/ module graph
    //#when every external importer of the feature is collected
    const importers = importersOutsideFeature()

    //#then the set is exactly the explicit command template and its exposed tool
    expect(importers).toEqual([...ALLOWED_IMPORTERS].sort())
  })

  test("NO file under src/hooks/ imports the feature", () => {
    //#given the whole src/ module graph
    //#when every external importer of the feature is collected
    const importers = importersOutsideFeature()

    //#then no hook, at any depth, is among them
    expect(importers.filter((f) => f.startsWith("hooks/"))).toEqual([])
  })

  test("NO file under src/hooks/niobe/ imports the feature", () => {
    //#given the whole src/ module graph
    //#when every external importer of the feature is collected
    const importers = importersOutsideFeature()

    //#then the niobe hook does not reach it
    expect(importers.filter((f) => f.startsWith("hooks/niobe/"))).toEqual([])
  })

  test("NO file under src/plugin/handlers/ imports the feature", () => {
    //#given the whole src/ module graph
    //#when every external importer of the feature is collected
    const importers = importersOutsideFeature()

    //#then no plugin handler reaches it either
    expect(importers.filter((f) => f.startsWith("plugin/handlers/"))).toEqual([])
  })

  test("no automation directory references the command or the feature at all", () => {
    //#given the automation surfaces where an automatic trigger would live
    //#when their sources are scanned
    const hits: string[] = []
    for (const dir of AUTOMATION_DIRS) {
      for (const file of walk(join(SRC, dir))) {
        const source = readFileSync(file, "utf-8")
        if (/completion-review|completionReview/.test(source)) {
          hits.push(relative(SRC, file))
        }
      }
    }

    //#then the only plugin reference is the explicit tool registration, never a trigger
    const unexpected = hits.filter((hit) => hit !== REGISTRATION_FILE)
    expect(unexpected).toEqual([])
  })
})
