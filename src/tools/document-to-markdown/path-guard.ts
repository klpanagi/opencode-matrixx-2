import { lstatSync, realpathSync, statSync } from "node:fs"
import { extname, resolve } from "node:path"
import { isWithin } from "../../shared/io/path-containment"
import { DOCUMENT_EXTENSIONS, ERRORS, MAX_INPUT_BYTES } from "./constants"
import { DocumentToolError, type PathGuardDeps } from "./types"

const defaultDeps: PathGuardDeps = { lstatSync, realpathSync, statSync, resolve }
const supportedExtensions = new Set<string>(DOCUMENT_EXTENSIONS)

export interface ResolvedDocumentPath {
  realPath: string
  bytes: number
}

export function resolveDocumentPath(
  input: string,
  root: string,
  deps: PathGuardDeps = defaultDeps,
): ResolvedDocumentPath {
  const requested = deps.resolve(root, input)

  let stats: { isFile(): boolean; isSymbolicLink(): boolean }
  try {
    stats = deps.lstatSync(requested)
  } catch {
    throw new DocumentToolError("E_NOT_REGULAR", ERRORS.notRegular(requested))
  }
  if (!stats.isFile() && !stats.isSymbolicLink()) {
    throw new DocumentToolError("E_NOT_REGULAR", ERRORS.notRegular(requested))
  }

  let realPath: string
  try {
    realPath = deps.realpathSync(requested)
  } catch {
    throw new DocumentToolError("E_NOT_REGULAR", ERRORS.notRegular(requested))
  }

  let realRoot: string
  try {
    realRoot = deps.realpathSync(root)
  } catch {
    realRoot = deps.resolve(root, ".")
  }

  if (!isWithin(realRoot, realPath)) {
    throw new DocumentToolError("E_OUTSIDE", ERRORS.outside(realPath, realRoot))
  }

  const extension = extname(realPath).toLowerCase()
  if (!supportedExtensions.has(extension)) {
    throw new DocumentToolError(
      "E_UNSUPPORTED_EXT",
      ERRORS.unsupportedExtension(extension, DOCUMENT_EXTENSIONS),
    )
  }

  let bytes: number
  try {
    const target = deps.statSync(realPath)
    if (!target.isFile()) {
      throw new DocumentToolError("E_NOT_REGULAR", ERRORS.notRegular(realPath))
    }
    bytes = target.size
  } catch (error) {
    if (error instanceof DocumentToolError) {
      throw error
    }
    throw new DocumentToolError("E_NOT_REGULAR", ERRORS.notRegular(realPath))
  }

  if (bytes > MAX_INPUT_BYTES) {
    throw new DocumentToolError("E_TOO_LARGE", ERRORS.tooLarge(bytes))
  }

  return { realPath, bytes }
}
