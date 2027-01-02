import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { basename, join, posix, resolve } from "node:path"

import {
  CODE_GRAPH_DEFAULT_MAX_FILES,
  CODE_GRAPH_DEFAULT_OUTPUT_PATH,
  CODE_GRAPH_MAX_FILE_BYTES,
  CODE_GRAPH_MAX_WARNINGS,
  CODE_GRAPH_SCHEMA_VERSION,
} from "./constants"
import { describeError } from "./errors"
import { type EnumerationResult, enumerateSourceFiles } from "./ignore"
import {
  type AnalyzedFileResult,
  type AnalyzeFilesOptions,
  type AnalyzeFilesResult,
  analyzeFiles,
  type CodeGraphSourceFile,
} from "./parser"
import { scrubRoot, toToolRelativePath } from "./paths"
import { assertWritableGraphTarget, CodeGraphStorageError, saveGraph } from "./storage"
import type {
  CodeGraphError,
  CodeGraphIndexResult,
  CodeGraphLanguage,
  CodeGraphSourceMetadata,
  IndexedKnowledgeGraph,
  SkippedLanguageReport,
} from "./types"
import { GraphBuilder } from "./vendor/analyzer/graph-builder"
import type { StructuralAnalysis } from "./vendor/types"

export type CodeGraphAnalyzer = (
  files: readonly CodeGraphSourceFile[],
  options?: AnalyzeFilesOptions,
) => Promise<AnalyzeFilesResult>

export interface IndexWorkspaceConfig {
  enabled?: boolean
  outputPath?: string
  maxFiles?: number
  languages?: CodeGraphLanguage[]
}

export interface IndexWorkspaceDeps {
  analyzer?: CodeGraphAnalyzer
  readFile?: (absolutePath: string) => string
  now?: () => Date
  gitHash?: (root: string) => string
}

export interface IndexWorkspaceOptions {
  root: string
  config?: IndexWorkspaceConfig
  deps?: IndexWorkspaceDeps
}

const IMPORT_EXTENSIONS = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".go",
  ".rs",
  ".java",
] as const
const JS_EXTENSION_PATTERN = /\.(?:js|jsx|mjs|cjs)$/

function elapsedMs(startedAt: number): number {
  return Math.max(0, Date.now() - startedAt)
}

function addWarning(warnings: string[], message: string): void {
  if (!warnings.includes(message)) warnings.push(message)
}

function boundedWarnings(warnings: readonly string[]): string[] {
  if (warnings.length <= CODE_GRAPH_MAX_WARNINGS) return [...warnings]
  const overflow = warnings.length - CODE_GRAPH_MAX_WARNINGS
  return [...warnings.slice(0, CODE_GRAPH_MAX_WARNINGS), `…${overflow} more`]
}

function resolveMaxFiles(value: number | undefined): number {
  if (value === undefined) return CODE_GRAPH_DEFAULT_MAX_FILES
  if (!Number.isFinite(value) || value < 1) return CODE_GRAPH_DEFAULT_MAX_FILES
  return Math.floor(value)
}

function defaultGitHash(root: string): string {
  try {
    return execFileSync("git", ["-C", root, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
    }).trim()
  } catch {
    return ""
  }
}

function defaultReadFile(absolutePath: string): string {
  return readFileSync(absolutePath, "utf8")
}

function failure(
  code: CodeGraphError["code"],
  message: string,
  startedAt: number,
  warnings: readonly string[],
  root: string,
): CodeGraphIndexResult {
  return {
    ok: false,
    error: { code, message: scrubRoot(message, root) },
    durationMs: elapsedMs(startedAt),
    warnings: boundedWarnings(warnings.map((warning) => scrubRoot(warning, root))),
  }
}

function resolveImportTarget(
  fromPath: string,
  source: string,
  indexedPaths: ReadonlySet<string>,
): string | null {
  if (!source.startsWith(".")) return null
  const normalized = posix.normalize(posix.join(posix.dirname(fromPath), source))
  if (normalized === ".." || normalized.startsWith("../") || posix.isAbsolute(normalized)) return null

  const bases = new Set<string>([normalized])
  if (JS_EXTENSION_PATTERN.test(normalized)) {
    bases.add(normalized.replace(JS_EXTENSION_PATTERN, ""))
  }

  for (const base of bases) {
    if (indexedPaths.has(base)) return base
    for (const extension of IMPORT_EXTENSIONS) {
      const withExtension = `${base}${extension}`
      if (indexedPaths.has(withExtension)) return withExtension
      const indexFile = `${base}/index${extension}`
      if (indexedPaths.has(indexFile)) return indexFile
    }
  }
  return null
}

function fileMetadata(filePath: string, analysis: StructuralAnalysis) {
  const summaries: Record<string, string> = {}
  for (const fn of analysis.functions) summaries[fn.name] = `${fn.name} in ${filePath}`
  for (const cls of analysis.classes) summaries[cls.name] = `${cls.name} in ${filePath}`
  return {
    summary: `Source file ${filePath}`,
    fileSummary: `Source file ${filePath}`,
    summaries,
    tags: [] as string[],
    complexity: "simple" as const,
  }
}

function cloneSkippedLanguages(reports: readonly SkippedLanguageReport[]): SkippedLanguageReport[] {
  return reports.map((report) => ({ ...report }))
}

function collectSources(
  root: string,
  relativePaths: readonly string[],
  readFile: (absolutePath: string) => string,
  warnings: string[],
): CodeGraphSourceFile[] {
  const sources: CodeGraphSourceFile[] = []
  for (const relativePath of relativePaths) {
    try {
      const content = readFile(join(root, relativePath))
      if (Buffer.byteLength(content, "utf8") > CODE_GRAPH_MAX_FILE_BYTES) {
        addWarning(warnings, `Skipped ${relativePath}: file exceeds ${CODE_GRAPH_MAX_FILE_BYTES} byte limit`)
        continue
      }
      sources.push({ path: relativePath, content })
    } catch (error) {
      addWarning(warnings, `Failed to read ${relativePath}: ${scrubRoot(describeError(error), root)}`)
    }
  }
  return sources
}

export async function indexWorkspace(options: IndexWorkspaceOptions): Promise<CodeGraphIndexResult> {
  const startedAt = Date.now()
  const warnings: string[] = []
  const config = options.config ?? {}
  const outputPath = config.outputPath ?? CODE_GRAPH_DEFAULT_OUTPUT_PATH
  const maxFiles = resolveMaxFiles(config.maxFiles)
  const languages = config.languages

  try {
    assertWritableGraphTarget(options.root, outputPath)
  } catch (error) {
    if (error instanceof CodeGraphStorageError) {
      return failure(error.code, error.message, startedAt, warnings, options.root)
    }
    return failure("OUTPUT_PATH_INVALID", describeError(error), startedAt, warnings, options.root)
  }

  let enumeration: EnumerationResult
  try {
    enumeration = enumerateSourceFiles(options.root, { output: outputPath, maxFiles, languages })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    if (code === "ENOENT" || code === "ENOTDIR") {
      return failure(
        "NO_FILES",
        `Workspace root is not readable: ${describeError(error)}`,
        startedAt,
        warnings,
        options.root,
      )
    }
    return failure(
      "INDEX_FAILED",
      `Failed to enumerate source files: ${describeError(error)}`,
      startedAt,
      warnings,
      options.root,
    )
  }

  if (enumeration.files.length === 0) {
    return failure("NO_FILES", "No indexable source files found", startedAt, warnings, options.root)
  }
  if (enumeration.truncated) {
    addWarning(warnings, `File enumeration truncated at maxFiles=${maxFiles}; index is partial`)
  }

  const sourceFiles = collectSources(
    options.root,
    enumeration.files,
    options.deps?.readFile ?? defaultReadFile,
    warnings,
  )
  if (sourceFiles.length === 0) {
    return failure("NO_FILES", "No source files could be read", startedAt, warnings, options.root)
  }

  const analyzer = options.deps?.analyzer ?? analyzeFiles
  let analyzed: AnalyzeFilesResult
  try {
    analyzed = await analyzer(sourceFiles)
  } catch (error) {
    return failure("INDEX_FAILED", `Analysis failed: ${describeError(error)}`, startedAt, warnings, options.root)
  }

  const analyzedByPath = new Map(analyzed.files.map((file) => [file.path, file]))
  const indexedFiles: AnalyzedFileResult[] = []
  for (const sourceFile of sourceFiles) {
    const analyzedFile = analyzedByPath.get(sourceFile.path)
    if (!analyzedFile) {
      addWarning(warnings, `No analysis result for ${sourceFile.path}`)
      continue
    }
    if (!analyzedFile.ok) {
      if (analyzedFile.error) addWarning(warnings, scrubRoot(analyzedFile.error, options.root))
      continue
    }
    indexedFiles.push(analyzedFile)
  }

  if (indexedFiles.length === 0) {
    return failure("NO_FILES", "No files could be indexed", startedAt, warnings, options.root)
  }

  const timestamp = (options.deps?.now ?? (() => new Date()))().toISOString()
  const gitHash = (options.deps?.gitHash ?? defaultGitHash)(options.root)
  const projectName = basename(resolve(options.root)) || "workspace"
  const builder = new GraphBuilder(projectName, gitHash)
  const indexedPaths = new Set(indexedFiles.map((file) => file.path))

  for (const file of indexedFiles) {
    builder.addFileWithAnalysis(file.path, file.analysis, fileMetadata(file.path, file.analysis))
    for (const importInfo of file.analysis.imports) {
      const target = resolveImportTarget(file.path, importInfo.source, indexedPaths)
      if (target && target !== file.path) {
        builder.addImportEdge(file.path, target)
      }
    }
  }

  const built = builder.build()
  built.project.analyzedAt = timestamp
  const skippedLanguages = cloneSkippedLanguages(analyzed.skippedLanguages)
  const finalWarnings = boundedWarnings(warnings.map((warning) => scrubRoot(warning, options.root)))
  const source: CodeGraphSourceMetadata = {
    schemaVersion: CODE_GRAPH_SCHEMA_VERSION,
    timestamp,
    filesIndexed: indexedFiles.length,
    skippedLanguages,
    truncated: enumeration.truncated,
    warnings: finalWarnings,
  }
  const graph: IndexedKnowledgeGraph = {
    ...built,
    source,
  }

  const saveResult = saveGraph(options.root, outputPath, graph, timestamp)
  if (!saveResult.ok) {
    const code = saveResult.code ?? "INDEX_FAILED"
    return failure(code, `Failed to persist graph: ${saveResult.reason}`, startedAt, warnings, options.root)
  }

  return {
    ok: true,
    graphPath: toToolRelativePath(options.root, saveResult.path),
    filesIndexed: indexedFiles.length,
    filesSkipped: enumeration.files.length - indexedFiles.length,
    nodes: graph.nodes.length,
    edges: graph.edges.length,
    languages: [...graph.project.languages],
    skippedLanguages,
    truncated: enumeration.truncated,
    durationMs: elapsedMs(startedAt),
    warnings: finalWarnings,
  }
}
