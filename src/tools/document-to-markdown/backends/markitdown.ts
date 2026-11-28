import { isCommandAvailable } from "../../../shared/runtime/command-available"
import {
  CONVERT_TIMEOUT_MS,
  DOCUMENT_EXTENSIONS,
  ERRORS,
  MARKITDOWN_PIN,
} from "../constants"
import {
  type ConverterBackend,
  type ConverterConvertOptions,
  DocumentToolError,
  type SpawnedProcess,
  type SpawnFn,
} from "../types"

const PYTHON_SHIM =
  "import sys; from markitdown import MarkItDown; sys.stdout.write(MarkItDown().convert_local(sys.argv[1]).markdown)"

const ENV_ALLOWLIST = ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "UV_CACHE_DIR"] as const

const MAX_STDERR_BYTES = 65_536

export interface MarkitdownBackendOptions {
  spawn?: SpawnFn
  workspaceRoot?: string
  envSource?: Record<string, string | undefined>
  isAvailable?: () => boolean
}

export function allowlistedEnv(
  source: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const env: Record<string, string> = {}
  for (const key of ENV_ALLOWLIST) {
    const value = source[key]
    if (value !== undefined) {
      env[key] = value
    }
  }
  return env
}

const defaultSpawn: SpawnFn = (cmd, options) => {
  const proc = Bun.spawn(cmd, {
    cwd: options.cwd,
    env: options.env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  })
  return {
    exited: proc.exited,
    stdout: proc.stdout,
    stderr: proc.stderr,
    signalCode: proc.signalCode,
    kill: () => {
      proc.kill()
    },
  }
}

export class MarkitdownBackend implements ConverterBackend {
  readonly name = "markitdown"

  readonly supportedExtensions: readonly string[] = DOCUMENT_EXTENSIONS

  private readonly spawn: SpawnFn
  private readonly workspaceRoot: string
  private readonly envSource: Record<string, string | undefined>
  private readonly availability: () => boolean

  constructor(options: MarkitdownBackendOptions = {}) {
    this.spawn = options.spawn ?? defaultSpawn
    this.workspaceRoot = options.workspaceRoot ?? process.cwd()
    this.envSource = options.envSource ?? process.env
    this.availability = options.isAvailable ?? (() => isCommandAvailable("uvx"))
  }

  isAvailable(): boolean {
    return this.availability()
  }

  async convert(
    absolutePath: string,
    options: ConverterConvertOptions,
  ): Promise<string> {
    const cmd = [
      "uvx",
      "--from",
      MARKITDOWN_PIN,
      "python",
      "-c",
      PYTHON_SHIM,
      absolutePath,
    ]

    let proc: SpawnedProcess
    try {
      proc = this.spawn(cmd, {
        cwd: this.workspaceRoot,
        env: allowlistedEnv(this.envSource),
        timeout: options.timeoutMs,
      })
    } catch (error) {
      throw new DocumentToolError("E_CONVERT", ERRORS.convert(-1, describeError(error)))
    }

    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        proc.kill()
        reject(new DocumentToolError("E_TIMEOUT", ERRORS.timeout(CONVERT_TIMEOUT_MS)))
      }, options.timeoutMs)
    })

    let outcome: ProcessOutcome
    try {
      outcome = await Promise.race([runProcess(proc, options.maxBytes), timedOut])
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer)
      }
    }

    if (outcome.signalCode !== null && outcome.signalCode !== undefined) {
      throw new DocumentToolError("E_TIMEOUT", ERRORS.timeout(CONVERT_TIMEOUT_MS))
    }
    if (outcome.truncated) {
      return outcome.stdout
    }
    if (outcome.exitCode !== 0) {
      throw new DocumentToolError("E_CONVERT", ERRORS.convert(outcome.exitCode, outcome.stderr))
    }
    return outcome.stdout
  }
}

interface ProcessOutcome {
  exitCode: number
  stdout: string
  stderr: string
  signalCode: string | number | null | undefined
  truncated: boolean
}

async function runProcess(proc: SpawnedProcess, maxBytes: number): Promise<ProcessOutcome> {
  const [stdout, stderr] = await Promise.all([
    readLimited(proc.stdout, maxBytes),
    readLimited(proc.stderr, MAX_STDERR_BYTES),
  ])
  if (stdout.truncated) {
    proc.kill()
  }
  const exitCode = await proc.exited
  return {
    exitCode,
    stdout: stdout.text,
    stderr: stderr.text,
    signalCode: proc.signalCode,
    truncated: stdout.truncated,
  }
}

async function readLimited(
  stream: ReadableStream<Uint8Array>,
  limit: number,
): Promise<{ text: string; truncated: boolean }> {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let truncated = false

  while (true) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    if (!value || value.byteLength === 0) {
      continue
    }
    const remaining = limit - total
    if (remaining <= 0) {
      truncated = true
      await reader.cancel().catch(() => undefined)
      break
    }
    if (value.byteLength > remaining) {
      chunks.push(value.subarray(0, remaining))
      total += remaining
      truncated = true
      await reader.cancel().catch(() => undefined)
      break
    }
    chunks.push(value)
    total += value.byteLength
  }

  const combined = new Uint8Array(total)
  let cursor = 0
  for (const chunk of chunks) {
    combined.set(chunk, cursor)
    cursor += chunk.byteLength
  }
  return { text: new TextDecoder().decode(combined), truncated }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

