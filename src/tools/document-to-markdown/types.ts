export interface ConverterConvertOptions {
  timeoutMs: number
  maxBytes: number
  pages?: string
}

export interface ConverterBackend {
  name: string
  supportedExtensions: readonly string[]
  isAvailable(): boolean
  convert(absolutePath: string, options: ConverterConvertOptions): Promise<string>
}

export class DocumentToolError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = "DocumentToolError"
    this.code = code
  }
}

export interface ConversionResult {
  markdown: string
  bytes: number
  backend: string
  truncated: boolean
  pages: string
}

export interface DocumentArgs {
  path: string
  max_chars?: number
  pages?: string
}

export interface PathGuardDeps {
  lstatSync(path: string): { isFile(): boolean; isSymbolicLink(): boolean }
  realpathSync(path: string): string
  statSync(path: string): { size: number; isFile(): boolean }
  resolve(root: string, input: string): string
}

export interface ArchiveGuardDeps {
  statSync(path: string): { size: number }
  openSync(path: string, flags: string): number
  readSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number): number
  closeSync(fd: number): void
}

export interface SpawnOptions {
  cwd: string
  env: Record<string, string>
  timeout: number
}

export interface SpawnedProcess {
  exited: Promise<number>
  stdout: ReadableStream<Uint8Array>
  stderr: ReadableStream<Uint8Array>
  signalCode?: string | number | null
  kill(): void
}

export type SpawnFn = (cmd: string[], options: SpawnOptions) => SpawnedProcess

export interface SpawnDeps {
  spawn: SpawnFn
}
