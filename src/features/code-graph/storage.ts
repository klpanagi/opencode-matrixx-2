import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { atomicWriteDetailed } from "../mission-state/atomic-write"
import { CODE_GRAPH_MAX_GRAPH_BYTES, CODE_GRAPH_SCHEMA_VERSION } from "./constants"
import { describeError } from "./errors"
import {
  hasJsonExtension,
  isUnderCodeGraphOutputDir,
  relationWithin,
  scrubRoot,
  toToolRelativePath,
} from "./paths"
import type { CodeGraphError, CodeGraphErrorCode } from "./types"
import { KnowledgeGraphSchema } from "./vendor/schema"
import type { KnowledgeGraph } from "./vendor/types"

const CODE_GRAPH_ERROR_MESSAGE_MAX_LENGTH = 500
const MESSAGE_TRUNCATION_SUFFIX = "...(truncated)"

export interface StoredCodeGraph {
  schemaVersion: number
  lastAnalyzedAt: string
  graph: KnowledgeGraph
}

export type LoadGraphResult =
  | { status: "loaded"; path: string; schemaVersion: number; lastAnalyzedAt: string; graph: KnowledgeGraph }
  | { status: "missing"; path: string }
  | { status: "corrupt"; path: string; error: CodeGraphError }
  | { status: "invalid-path"; path: string; error: CodeGraphError }

export type SaveGraphResult =
  | { ok: true; path: string }
  | { ok: false; path: string; reason: string; code?: CodeGraphErrorCode }

function previewValue(value: unknown, maxLength = 80): string {
  const text = String(value)
  if (text.length <= maxLength) return text
  return `${text.slice(0, maxLength - 3)}...`
}

function clampErrorMessage(message: string): string {
  if (message.length < CODE_GRAPH_ERROR_MESSAGE_MAX_LENGTH) return message
  const keep = CODE_GRAPH_ERROR_MESSAGE_MAX_LENGTH - 1 - MESSAGE_TRUNCATION_SUFFIX.length
  return `${message.slice(0, keep)}${MESSAGE_TRUNCATION_SUFFIX}`
}

export class CodeGraphStorageError extends Error {
  code: CodeGraphErrorCode
  path?: string

  constructor(code: CodeGraphErrorCode, message: string, path?: string) {
    const suffix = path ? ` (path=${path})` : ""
    const fullMessage = `[code-graph] ${code}: ${message}${suffix}`
    super(code === "GRAPH_CORRUPT" ? clampErrorMessage(fullMessage) : fullMessage)
    this.name = "CodeGraphStorageError"
    this.code = code
    this.path = path
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function realRoot(root: string): string {
  return realpathSync(resolve(root))
}

function deepestExistingLexicalPath(target: string): string {
  let current = target
  let parent = dirname(current)
  while (current !== parent && !existsSync(current)) {
    current = parent
    parent = dirname(current)
  }
  return current
}

function assertInsideRoot(rootReal: string, candidate: string, output: string): void {
  const rel = relationWithin(rootReal, candidate)
  if (rel === null) {
    throw new CodeGraphStorageError(
      "OUTPUT_PATH_INVALID",
      `output path escapes the project root: ${output}`,
      output,
    )
  }
  if (rel === "") {
    throw new CodeGraphStorageError(
      "OUTPUT_PATH_INVALID",
      "output path must be a file, not the project root itself",
      output,
    )
  }
}

function assertNotReservedTarget(output: string): void {
  const segments = output.split(/[\\/]+/).filter((segment) => segment.length > 0 && segment !== ".")
  if (segments.some((segment) => segment.toLowerCase().replace(/[. ]+$/, "") === ".git")) {
    throw new CodeGraphStorageError("OUTPUT_PATH_INVALID", "output path must not target .git", output)
  }
}

function validateOutputShape(output: string): void {
  if (output.trim() === "") {
    throw new CodeGraphStorageError("OUTPUT_PATH_INVALID", "output path is empty")
  }
  if (isAbsolute(output)) {
    throw new CodeGraphStorageError("OUTPUT_PATH_INVALID", "output path must be relative to the project root")
  }
  assertNotReservedTarget(output)
  if (!hasJsonExtension(output)) {
    throw new CodeGraphStorageError("OUTPUT_PATH_INVALID", `output path must end with .json: ${output}`, output)
  }
}

function resolveContainedPath(root: string, output: string): { rootReal: string; candidate: string } {
  validateOutputShape(output)
  let rootReal: string
  try {
    rootReal = realRoot(root)
  } catch (error) {
    throw new CodeGraphStorageError(
      "OUTPUT_PATH_INVALID",
      `project root is not resolvable: ${scrubRoot(describeError(error), root)}`,
    )
  }
  const resolved = resolve(rootReal, output)
  const existingLexical = deepestExistingLexicalPath(resolved)
  let existingReal: string
  try {
    existingReal = realpathSync(existingLexical)
  } catch (error) {
    throw new CodeGraphStorageError(
      "OUTPUT_PATH_INVALID",
      `output path is not resolvable: ${scrubRoot(describeError(error), root)}`,
      output,
    )
  }
  const lexicalRemainder = relative(existingLexical, resolved)
  const realCandidate = lexicalRemainder === "" ? existingReal : join(existingReal, lexicalRemainder)
  assertInsideRoot(rootReal, realCandidate, output)
  return { rootReal, candidate: realCandidate }
}

export function assertWritableGraphTarget(root: string, output: string): string {
  const { rootReal, candidate } = resolveContainedPath(root, output)
  if (isUnderCodeGraphOutputDir(rootReal, candidate)) return candidate
  if (!existsSync(candidate)) return candidate

  const relativeTarget = toToolRelativePath(root, candidate)
  let stats: ReturnType<typeof statSync>
  try {
    stats = statSync(candidate)
  } catch {
    throw new CodeGraphStorageError(
      "OUTPUT_PATH_INVALID",
      `refusing to overwrite existing non-file output: ${relativeTarget}`,
      relativeTarget,
    )
  }
  if (!stats.isFile()) {
    throw new CodeGraphStorageError(
      "OUTPUT_PATH_INVALID",
      `refusing to overwrite existing non-file output: ${relativeTarget}`,
      relativeTarget,
    )
  }
  if (stats.size > CODE_GRAPH_MAX_GRAPH_BYTES) {
    throw new CodeGraphStorageError(
      "OUTPUT_PATH_INVALID",
      `refusing to overwrite oversized output: ${relativeTarget}`,
      relativeTarget,
    )
  }
  let text: string
  try {
    text = readFileSync(candidate, "utf8")
  } catch {
    throw new CodeGraphStorageError(
      "OUTPUT_PATH_INVALID",
      `refusing to overwrite unreadable output: ${relativeTarget}`,
      relativeTarget,
    )
  }
  try {
    deserializeGraph(text)
  } catch {
    throw new CodeGraphStorageError(
      "OUTPUT_PATH_INVALID",
      `refusing to overwrite existing file that is not a stored code graph: ${relativeTarget}`,
      relativeTarget,
    )
  }
  return candidate
}

function resolveLoadableGraphPath(root: string, output: string): string {
  return resolveContainedPath(root, output).candidate
}

function corruptLoad(filePath: string, message: string): LoadGraphResult {
  const error = new CodeGraphStorageError("GRAPH_CORRUPT", message)
  return { status: "corrupt", path: filePath, error: { code: error.code, message: error.message } }
}

export function resolveGraphPath(root: string, output: string): string {
  return assertWritableGraphTarget(root, output)
}

export function serializeGraph(graph: KnowledgeGraph, lastAnalyzedAt?: string): string {
  const document: StoredCodeGraph = {
    schemaVersion: CODE_GRAPH_SCHEMA_VERSION,
    lastAnalyzedAt: lastAnalyzedAt ?? new Date().toISOString(),
    graph,
  }
  return JSON.stringify(document, null, 2)
}

function corrupt(message: string): CodeGraphStorageError {
  return new CodeGraphStorageError("GRAPH_CORRUPT", message)
}

function formatValidationMessage(issues: ReadonlyArray<{ path?: readonly PropertyKey[]; message?: string }>): string {
  const first = issues[0]
  const pathText =
    first?.path && first.path.length > 0 ? first.path.map((segment) => String(segment)).join(".") : "(root)"
  const firstMessage = first?.message ?? "invalid graph"
  const remaining = issues.length - 1
  const suffix = remaining > 0 ? ` (+${remaining} more issues)` : ""
  return `${previewValue(pathText, 120)}: ${previewValue(firstMessage, 200)}${suffix}`
}

function toKnowledgeGraph(raw: Record<string, unknown>): KnowledgeGraph {
  const parsed = KnowledgeGraphSchema.safeParse(raw)
  if (!parsed.success) {
    throw corrupt(formatValidationMessage(parsed.error.issues))
  }
  return raw as unknown as KnowledgeGraph
}

export function deserializeGraph(
  text: string,
  maxBytes: number = CODE_GRAPH_MAX_GRAPH_BYTES,
): StoredCodeGraph {
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw corrupt(`graph document exceeds ${maxBytes} bytes limit`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    throw corrupt(`invalid JSON: ${previewValue(describeError(error), 200)}`)
  }
  if (!isRecord(raw)) throw corrupt("document is not a JSON object")
  const { schemaVersion, lastAnalyzedAt, graph } = raw
  if (schemaVersion !== CODE_GRAPH_SCHEMA_VERSION) {
    throw corrupt(`unsupported schemaVersion: ${previewValue(schemaVersion)} (expected ${CODE_GRAPH_SCHEMA_VERSION})`)
  }
  if (typeof lastAnalyzedAt !== "string" || lastAnalyzedAt === "") {
    throw corrupt("lastAnalyzedAt must be a non-empty string")
  }
  if (!isRecord(graph)) throw corrupt("graph is not an object")
  return { schemaVersion, lastAnalyzedAt, graph: toKnowledgeGraph(graph) }
}

function saveFailure(
  root: string,
  output: string,
  error: unknown,
): { ok: false; path: string; reason: string; code?: CodeGraphErrorCode } {
  let reason: string
  let code: CodeGraphErrorCode | undefined
  if (error instanceof CodeGraphStorageError) {
    reason = error.message
    code = error.code
  } else {
    reason = describeError(error)
  }
  return {
    ok: false,
    path: toToolRelativePath(root, output),
    reason: scrubRoot(reason, root),
    code,
  }
}

export function saveGraph(
  root: string,
  output: string,
  graph: KnowledgeGraph,
  lastAnalyzedAt?: string,
): SaveGraphResult {
  let filePath: string
  try {
    filePath = assertWritableGraphTarget(root, output)
  } catch (error) {
    return saveFailure(root, output, error)
  }
  try {
    mkdirSync(dirname(filePath), { recursive: true })
  } catch (error) {
    return {
      ok: false,
      path: toToolRelativePath(root, filePath),
      reason: scrubRoot(describeError(error), root),
    }
  }
  // Re-check immediately before writing: the target may change after preflight and mkdir (TOCTOU).
  try {
    filePath = assertWritableGraphTarget(root, output)
  } catch (error) {
    return saveFailure(root, output, error)
  }
  const result = atomicWriteDetailed(filePath, serializeGraph(graph, lastAnalyzedAt))
  return result.ok
    ? { ok: true, path: filePath }
    : { ok: false, path: toToolRelativePath(root, filePath), reason: scrubRoot(result.reason, root) }
}

export function loadGraph(root: string, output: string): LoadGraphResult {
  let filePath: string
  try {
    filePath = resolveLoadableGraphPath(root, output)
  } catch (error) {
    const isStorageError = error instanceof CodeGraphStorageError
    return {
      status: "invalid-path",
      path: toToolRelativePath(root, output),
      error: isStorageError
        ? { code: error.code, message: scrubRoot(error.message, root) }
        : { code: "OUTPUT_PATH_INVALID", message: scrubRoot(describeError(error), root) },
    }
  }
  if (!existsSync(filePath)) {
    return { status: "missing", path: filePath }
  }
  let size: number
  try {
    size = statSync(filePath).size
  } catch (error) {
    return corruptLoad(filePath, `unreadable graph file: ${scrubRoot(describeError(error), root)}`)
  }
  if (size > CODE_GRAPH_MAX_GRAPH_BYTES) {
    return corruptLoad(filePath, `graph file exceeds ${CODE_GRAPH_MAX_GRAPH_BYTES} bytes limit`)
  }
  let text: string
  try {
    text = readFileSync(filePath, "utf8")
  } catch (error) {
    return corruptLoad(filePath, `unreadable graph file: ${scrubRoot(describeError(error), root)}`)
  }
  try {
    const doc = deserializeGraph(text)
    return {
      status: "loaded",
      path: filePath,
      schemaVersion: doc.schemaVersion,
      lastAnalyzedAt: doc.lastAnalyzedAt,
      graph: doc.graph,
    }
  } catch (error) {
    if (error instanceof CodeGraphStorageError) {
      return {
        status: "corrupt",
        path: filePath,
        error: { code: error.code, message: error.message },
      }
    }
    return corruptLoad(filePath, scrubRoot(describeError(error), root))
  }
}
