import { createRequire } from "node:module"
import { extname } from "node:path"

import type { Language as WebTreeSitterLanguage, Node as WebTreeSitterNode } from "web-tree-sitter"

import { CODE_GRAPH_LANGUAGE_EXTENSIONS, SHIPPED_GRAMMARS } from "./constants"
import { describeError } from "./errors"
import type { CodeGraphLanguage, SkippedLanguageReport } from "./types"
import { loadExtractors } from "./vendor/plugins/extractors/load-extractors"
import type { LanguageExtractor } from "./vendor/plugins/extractors/types"
import type { StructuralAnalysis } from "./vendor/types"

export type GrammarPathResolver = (specifier: string) => string

export interface GrammarTree {
  readonly rootNode: WebTreeSitterNode
  delete(): void
}

export interface GrammarParser {
  setLanguage(language: WebTreeSitterLanguage): unknown
  parse(content: string): GrammarTree | null
}

export interface GrammarRuntime {
  Parser: {
    init(): Promise<void>
    new (): GrammarParser
  }
  Language: {
    load(wasmPath: string): Promise<WebTreeSitterLanguage>
  }
}

export type GrammarRuntimeLoader = () => Promise<GrammarRuntime>

export interface GrammarLoaderOptions {
  resolver?: GrammarPathResolver
  runtimeLoader?: GrammarRuntimeLoader
}

export type GrammarLoadResult =
  | { status: "loaded"; language: CodeGraphLanguage; parser: GrammarParser }
  | { status: "skipped"; language: CodeGraphLanguage; reason: string }

export interface CodeGraphSourceFile {
  path: string
  content: string
}

export interface AnalyzedFileResult {
  path: string
  language: CodeGraphLanguage | null
  analysis: StructuralAnalysis
  ok: boolean
  error?: string
}

export interface AnalyzeFilesResult {
  files: AnalyzedFileResult[]
  skippedLanguages: SkippedLanguageReport[]
}

export type LanguageExtractorLoader = (language: CodeGraphLanguage) => Promise<LanguageExtractor | null>

export interface AnalyzeFilesOptions {
  loader?: GrammarLoader
  resolver?: GrammarPathResolver
  runtimeLoader?: GrammarRuntimeLoader
  extractorLoader?: LanguageExtractorLoader
}

function resolveGrammarWithRequire(specifier: string): string {
  const require = createRequire(import.meta.url)
  return require.resolve(specifier)
}

const defaultRuntimeLoader: GrammarRuntimeLoader = async () => {
  const module = await import("web-tree-sitter")
  return { Parser: module.Parser, Language: module.Language }
}

function emptyAnalysis(): StructuralAnalysis {
  return { functions: [], classes: [], imports: [], exports: [] }
}

function extractorLanguage(language: CodeGraphLanguage): string {
  if (language === "tsx") return "typescript"
  if (language === "jsx") return "javascript"
  return language
}

async function defaultExtractorLoader(language: CodeGraphLanguage): Promise<LanguageExtractor | null> {
  const extractors = await loadExtractors([extractorLanguage(language)])
  return extractors[0] ?? null
}

function unsupportedLanguageLabel(filePath: string): string {
  const extension = extname(filePath).replace(/^\./, "").toLowerCase()
  return extension.length > 0 ? extension : "unknown"
}

function recordSkippedLanguage(
  skipped: Map<string, SkippedLanguageReport>,
  language: string,
  reason: string,
): void {
  const existing = skipped.get(language)
  if (existing) {
    existing.files += 1
    return
  }
  skipped.set(language, { language, reason, files: 1 })
}

function extractFileStructure(
  parser: GrammarParser,
  extractor: LanguageExtractor,
  content: string,
): StructuralAnalysis {
  const tree = parser.parse(content)
  if (!tree) {
    throw new Error("Parser returned no syntax tree")
  }
  try {
    return extractor.extractStructure(tree.rootNode)
  } finally {
    tree.delete()
  }
}

export function detectLanguage(filePath: string): CodeGraphLanguage | null {
  const extension = extname(filePath).replace(/^\./, "").toLowerCase()
  if (extension.length === 0) return null
  if (!Object.hasOwn(CODE_GRAPH_LANGUAGE_EXTENSIONS, extension)) return null
  return CODE_GRAPH_LANGUAGE_EXTENSIONS[extension]
}

export class GrammarLoader {
  private readonly resolver: GrammarPathResolver
  private readonly runtimeLoader: GrammarRuntimeLoader
  private runtimePromise: Promise<GrammarRuntime> | null = null
  private readonly parserCache = new Map<CodeGraphLanguage, Promise<GrammarLoadResult>>()

  constructor(options: GrammarLoaderOptions = {}) {
    this.resolver = options.resolver ?? resolveGrammarWithRequire
    this.runtimeLoader = options.runtimeLoader ?? defaultRuntimeLoader
  }

  async loadParser(language: CodeGraphLanguage): Promise<GrammarLoadResult> {
    const cached = this.parserCache.get(language)
    if (cached) return cached

    const pending = this.loadParserUncached(language)
    this.parserCache.set(language, pending)
    return pending
  }

  private async loadParserUncached(language: CodeGraphLanguage): Promise<GrammarLoadResult> {
    const shipped = SHIPPED_GRAMMARS[language]
    const specifier = `${shipped.grammarPackage}/${shipped.wasmFile}`
    try {
      const wasmPath = this.resolver(specifier)
      const runtime = await this.getRuntime()
      const treeSitterLanguage = await runtime.Language.load(wasmPath)
      const parser = new runtime.Parser()
      parser.setLanguage(treeSitterLanguage)
      return { status: "loaded", language, parser }
    } catch (error) {
      return {
        status: "skipped",
        language,
        reason: `Grammar unavailable for ${language} (${specifier}): ${describeError(error)}`,
      }
    }
  }

  private async getRuntime(): Promise<GrammarRuntime> {
    if (!this.runtimePromise) {
      this.runtimePromise = (async () => {
        const runtime = await this.runtimeLoader()
        await runtime.Parser.init()
        return runtime
      })().catch((error) => {
        this.runtimePromise = null
        throw error
      })
    }
    return this.runtimePromise
  }
}

let defaultGrammarLoader: GrammarLoader | null = null

function getDefaultGrammarLoader(): GrammarLoader {
  if (!defaultGrammarLoader) defaultGrammarLoader = new GrammarLoader()
  return defaultGrammarLoader
}

export async function analyzeFiles(
  files: readonly CodeGraphSourceFile[],
  options: AnalyzeFilesOptions = {},
): Promise<AnalyzeFilesResult> {
  const loader =
    options.loader ??
    (options.resolver || options.runtimeLoader
      ? new GrammarLoader({ resolver: options.resolver, runtimeLoader: options.runtimeLoader })
      : getDefaultGrammarLoader())
  const extractorLoader = options.extractorLoader ?? defaultExtractorLoader
  const extractorCache = new Map<CodeGraphLanguage, Promise<LanguageExtractor | null>>()
  const skipped = new Map<string, SkippedLanguageReport>()
  const results: AnalyzedFileResult[] = []

  const getExtractor = (language: CodeGraphLanguage): Promise<LanguageExtractor | null> => {
    const cached = extractorCache.get(language)
    if (cached) return cached
    const pending = extractorLoader(language)
    extractorCache.set(language, pending)
    return pending
  }

  for (const file of files) {
    const language = detectLanguage(file.path)
    if (!language) {
      const label = unsupportedLanguageLabel(file.path)
      const reason = "Unsupported language"
      recordSkippedLanguage(skipped, label, reason)
      results.push({ path: file.path, language: null, analysis: emptyAnalysis(), ok: false, error: reason })
      continue
    }

    let grammar: GrammarLoadResult
    try {
      grammar = await loader.loadParser(language)
    } catch (error) {
      const reason = `Grammar unavailable for ${language}: ${describeError(error)}`
      recordSkippedLanguage(skipped, language, reason)
      results.push({ path: file.path, language, analysis: emptyAnalysis(), ok: false, error: reason })
      continue
    }

    if (grammar.status === "skipped") {
      recordSkippedLanguage(skipped, language, grammar.reason)
      results.push({ path: file.path, language, analysis: emptyAnalysis(), ok: false, error: grammar.reason })
      continue
    }

    let extractor: LanguageExtractor | null
    try {
      extractor = await getExtractor(language)
    } catch (error) {
      const reason = `Structural extractor unavailable for ${language}: ${describeError(error)}`
      recordSkippedLanguage(skipped, language, reason)
      results.push({ path: file.path, language, analysis: emptyAnalysis(), ok: false, error: reason })
      continue
    }

    if (!extractor) {
      const reason = `No structural extractor available for ${language}`
      recordSkippedLanguage(skipped, language, reason)
      results.push({ path: file.path, language, analysis: emptyAnalysis(), ok: false, error: reason })
      continue
    }

    try {
      const analysis = extractFileStructure(grammar.parser, extractor, file.content)
      results.push({ path: file.path, language, analysis, ok: true })
    } catch (error) {
      results.push({
        path: file.path,
        language,
        analysis: emptyAnalysis(),
        ok: false,
        error: describeError(error),
      })
    }
  }

  return { files: results, skippedLanguages: [...skipped.values()] }
}
