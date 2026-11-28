export { assertZipWithinLimits } from "./archive-guard"
export { resolveBackends } from "./backends"
export { MarkitdownBackend } from "./backends/markitdown"
export { TypescriptBackend } from "./backends/typescript"
export {
  DOCUMENT_EXTENSIONS,
  DOCUMENT_TOOL_NAME,
  OOXML_EXTENSIONS,
  TYPESCRIPT_EXTENSIONS,
} from "./constants"
export type { ConvertDocumentDeps, DocumentContext } from "./documents"
export { convertDocument } from "./documents"
export type { ResolvedDocumentPath } from "./path-guard"
export { resolveDocumentPath } from "./path-guard"
export { createDocumentToMarkdownTool } from "./tools"
export type {
  ArchiveGuardDeps,
  ConversionResult,
  ConverterBackend,
  ConverterConvertOptions,
  DocumentArgs,
  PathGuardDeps,
  SpawnDeps,
  SpawnedProcess,
  SpawnFn,
} from "./types"
export { DocumentToolError } from "./types"
export type { ZipEntry } from "./zip-directory"
export { readZipDirectory, readZipEntry } from "./zip-directory"
