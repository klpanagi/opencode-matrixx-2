import { extname } from "node:path"
import { assertZipWithinLimits } from "./archive-guard"
import { resolveBackends } from "./backends"
import {
  CONVERT_TIMEOUT_MS,
  DEFAULT_MAX_CHARS,
  ERRORS,
  MAX_MAX_CHARS,
  MAX_STDOUT_BYTES,
  MIN_MAX_CHARS,
  OOXML_EXTENSIONS,
  UNTRUSTED_BANNER,
} from "./constants"
import { resolveDocumentPath } from "./path-guard"
import {
  type ArchiveGuardDeps,
  type ConversionResult,
  type ConverterBackend,
  type DocumentArgs,
  DocumentToolError,
  type PathGuardDeps,
} from "./types"

const ooxmlExtensions = new Set<string>(OOXML_EXTENSIONS)

export interface DocumentContext {
  directory: string
  worktree?: string
  /** Additional roots the path guard accepts; the workspace root is always the first entry. */
  roots?: readonly string[]
}

export interface ConvertDocumentDeps {
  pathGuard?: PathGuardDeps
  archiveGuard?: ArchiveGuardDeps
  assertArchive?: (absolutePath: string, deps?: ArchiveGuardDeps) => void
  resolveBackends?: () => ConverterBackend[]
}

function selectBackend(
  candidates: readonly ConverterBackend[],
  extension: string,
): ConverterBackend | null {
  for (const candidate of candidates) {
    if (candidate.isAvailable() && candidate.supportedExtensions.includes(extension)) {
      return candidate
    }
  }
  return null
}

export async function convertDocument(
  args: DocumentArgs,
  ctx: DocumentContext,
  deps: ConvertDocumentDeps = {},
): Promise<ConversionResult> {
  const root = ctx.worktree || ctx.directory
  const roots = ctx.roots && ctx.roots.length > 0 ? ctx.roots : [root]
  const { realPath, bytes } = resolveDocumentPath(args.path, roots, deps.pathGuard)

  const extension = extname(realPath).toLowerCase()
  if (ooxmlExtensions.has(extension)) {
    const assertArchive = deps.assertArchive ?? assertZipWithinLimits
    assertArchive(realPath, deps.archiveGuard)
  }

  const candidates = deps.resolveBackends ? deps.resolveBackends() : resolveBackends()
  const backend = selectBackend(candidates, extension)
  if (!backend) {
    throw new DocumentToolError("E_NO_BACKEND", ERRORS.noBackend(extension))
  }

  const markdown = await backend.convert(realPath, {
    timeoutMs: CONVERT_TIMEOUT_MS,
    maxBytes: MAX_STDOUT_BYTES,
    pages: args.pages,
  })

  const maxChars = clampMaxChars(args.max_chars)
  const totalChars = markdown.length
  const truncated = totalChars > maxChars
  const body = truncated ? markdown.slice(0, maxChars) : markdown
  const pages = args.pages ?? "all"

  const lines = [
    `<document path="${args.path}" bytes="${bytes}" backend="${backend.name}" truncated="${truncated}" pages="${pages}">`,
    UNTRUSTED_BANNER,
    body,
  ]
  if (truncated) {
    lines.push(
      `[truncated at ${maxChars} of ${totalChars} chars; call again with a larger max_chars or narrower pages]`,
    )
  }
  lines.push("</document>")

  return {
    markdown: lines.join("\n"),
    bytes,
    backend: backend.name,
    truncated,
    pages,
  }
}

function clampMaxChars(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_MAX_CHARS
  }
  return Math.min(MAX_MAX_CHARS, Math.max(MIN_MAX_CHARS, Math.floor(value)))
}
