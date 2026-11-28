import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { MarkitdownBackend } from "../../../src/tools/document-to-markdown/backends/markitdown"
import {
  CONVERT_TIMEOUT_MS,
  DOCUMENT_EXTENSIONS,
  MARKITDOWN_PIN,
  MAX_STDOUT_BYTES,
} from "../../../src/tools/document-to-markdown/constants"
import {
  DocumentToolError,
  type SpawnedProcess,
  type SpawnFn,
} from "../../../src/tools/document-to-markdown/types"

interface CapturedSpawn {
  cmd: string[]
  opts: { cwd: string; env: Record<string, string>; timeout: number }
}

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
}

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

interface FakeProcessOptions {
  exitCode?: number
  stdout?: Uint8Array
  stderr?: Uint8Array
  signalCode?: string | null
  neverExits?: boolean
  onKill?: () => void
}

function fakeProcess(options: FakeProcessOptions = {}): SpawnedProcess {
  return {
    exited: options.neverExits ? new Promise<number>(() => undefined) : Promise.resolve(options.exitCode ?? 0),
    stdout: streamOf(options.stdout ?? new Uint8Array()),
    stderr: streamOf(options.stderr ?? new Uint8Array()),
    signalCode: options.signalCode ?? null,
    kill: () => {
      options.onKill?.()
    },
  }
}

const ORIGINAL_ENV = { ...process.env }

beforeEach(() => {
  process.env.OPENAI_API_KEY = "test-openai-key"
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key"
  process.env.GITHUB_TOKEN = "test-github-token"
  process.env.AWS_SECRET_ACCESS_KEY = "test-aws-key"
})

afterEach(() => {
  process.env = { ...ORIGINAL_ENV }
})

describe("MarkitdownBackend", () => {
  test("spawns the pinned uvx conversion with an allowlisted env, fixed cwd and timeout", async () => {
    //#given a spawn stub capturing argv and options
    const captured: CapturedSpawn[] = []
    const spawn: SpawnFn = (cmd, opts) => {
      captured.push({ cmd, opts })
      return fakeProcess({ stdout: encode("# markdown") })
    }
    const backend = new MarkitdownBackend({ spawn, workspaceRoot: "/workspace/root" })
    //#when
    const markdown = await backend.convert("/workspace/root/doc.pdf", {
      timeoutMs: CONVERT_TIMEOUT_MS,
      maxBytes: MAX_STDOUT_BYTES,
      pages: "1-5,9",
    })
    //#then
    expect(markdown).toBe("# markdown")
    expect(captured).toHaveLength(1)
    const call = captured[0] as CapturedSpawn
    expect(call.cmd[0]).toBe("uvx")
    expect(call.cmd[1]).toBe("--from")
    expect(call.cmd[2]).toBe(MARKITDOWN_PIN)
    expect(call.cmd[3]).toBe("python")
    expect(call.cmd[4]).toBe("-c")
    expect(call.cmd[5]).toContain("MarkItDown().convert_local")
    expect(call.cmd[call.cmd.length - 1]).toBe("/workspace/root/doc.pdf")
    expect(call.opts.timeout).toBe(30000)
    expect(call.opts.cwd).toBe("/workspace/root")
    expect(call.opts.env.PATH).toBeDefined()
    const envKeys = Object.keys(call.opts.env)
    for (const forbidden of [
      "OPENAI_API_KEY",
      "ANTHROPIC_API_KEY",
      "GITHUB_TOKEN",
      "AWS_SECRET_ACCESS_KEY",
    ]) {
      expect(envKeys).not.toContain(forbidden)
    }
    expect(envKeys.some((key) => key.startsWith("AWS_"))).toBe(false)
  })

  test("declares every document extension because MarkItDown is the universal fallback", () => {
    //#given the backend instance
    const backend = new MarkitdownBackend({ isAvailable: () => true })
    //#when / #then
    expect([...backend.supportedExtensions]).toEqual([...DOCUMENT_EXTENSIONS])
  })

  test("maps a timeout to E_TIMEOUT and kills the process", async () => {
    //#given a process that never exits and a short timeout
    let killed = false
    const spawn: SpawnFn = () => fakeProcess({ neverExits: true, onKill: () => { killed = true } })
    const backend = new MarkitdownBackend({ spawn, workspaceRoot: "/workspace/root" })
    //#when
    let caught: unknown
    try {
      await backend.convert("/workspace/root/doc.pdf", { timeoutMs: 5, maxBytes: MAX_STDOUT_BYTES })
    } catch (error) {
      caught = error
    }
    //#then
    expect(caught).toBeInstanceOf(DocumentToolError)
    expect((caught as DocumentToolError).code).toBe("E_TIMEOUT")
    expect((caught as DocumentToolError).message).toContain("conversion timed out after 30000ms")
    expect(killed).toBe(true)
  })

  test("maps a killed process to E_TIMEOUT", async () => {
    //#given an exited process reporting a kill signal
    const spawn: SpawnFn = () => fakeProcess({ exitCode: 137, signalCode: "SIGKILL" })
    const backend = new MarkitdownBackend({ spawn, workspaceRoot: "/workspace/root" })
    //#when
    let caught: unknown
    try {
      await backend.convert("/workspace/root/doc.pdf", { timeoutMs: CONVERT_TIMEOUT_MS, maxBytes: MAX_STDOUT_BYTES })
    } catch (error) {
      caught = error
    }
    //#then
    expect(caught).toBeInstanceOf(DocumentToolError)
    expect((caught as DocumentToolError).code).toBe("E_TIMEOUT")
  })

  test("maps a non-zero exit to E_CONVERT with the first 500 stderr chars", async () => {
    //#given a failed process with a long stderr
    const stderr = `${"x".repeat(600)}TAIL`
    const spawn: SpawnFn = () => fakeProcess({ exitCode: 2, stderr: encode(stderr) })
    const backend = new MarkitdownBackend({ spawn, workspaceRoot: "/workspace/root" })
    //#when
    let caught: unknown
    try {
      await backend.convert("/workspace/root/doc.pdf", { timeoutMs: CONVERT_TIMEOUT_MS, maxBytes: MAX_STDOUT_BYTES })
    } catch (error) {
      caught = error
    }
    //#then
    expect(caught).toBeInstanceOf(DocumentToolError)
    const error = caught as DocumentToolError
    expect(error.code).toBe("E_CONVERT")
    expect(error.message).toContain("conversion failed (exit 2)")
    expect(error.message).toContain("x".repeat(500))
    expect(error.message).not.toContain("TAIL")
  })

  test("caps captured stdout at MAX_STDOUT_BYTES", async () => {
    //#given a 9 MiB stdout payload
    const spawn: SpawnFn = () => fakeProcess({ stdout: new Uint8Array(9 * 1024 * 1024).fill(97) })
    const backend = new MarkitdownBackend({ spawn, workspaceRoot: "/workspace/root" })
    //#when
    const markdown = await backend.convert("/workspace/root/doc.pdf", {
      timeoutMs: CONVERT_TIMEOUT_MS,
      maxBytes: MAX_STDOUT_BYTES,
    })
    //#then
    expect(markdown.length).toBe(MAX_STDOUT_BYTES)
  })

  test("reports availability from the injected probe", () => {
    //#given probes returning true and false
    //#when / #then
    expect(new MarkitdownBackend({ isAvailable: () => true }).isAvailable()).toBe(true)
    expect(new MarkitdownBackend({ isAvailable: () => false }).isAvailable()).toBe(false)
  })
})
