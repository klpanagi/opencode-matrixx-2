/**
 * T13 — pdf_extract_figures Python-availability memoization.
 *
 * `ensurePythonAvailable` runs two `Bun.spawnSync` probes (`python3 --version`
 * and `import fitz`). The cache is keyed on `(process.env.PATH, Bun.spawnSync
 * identity)` so repeat calls reuse the result while tests that reassign
 * `Bun.spawnSync` (or PATH changes) force a fresh probe.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MatrixxToolContext } from "../../../src/shared/tool/define-tool"
import * as pdfToolsModule from "../../../src/tools/pdf-extract-figures/tools"

const { createPdfExtractFiguresTool } = pdfToolsModule

const mockContext = { sessionID: "test-session" } as MatrixxToolContext

interface SpawnSyncResult {
  exitCode: number
  stdout: Buffer
  stderr: Buffer
}

type SpawnSyncHandler = (cmd: string[], opts?: unknown) => SpawnSyncResult

interface ResetSeamModule {
  _resetPythonAvailabilityCacheForTesting?: () => void
}

function resetPythonAvailabilityCacheForTesting(): void {
  const seam = (pdfToolsModule as unknown as ResetSeamModule)._resetPythonAvailabilityCacheForTesting
  if (typeof seam === "function") seam()
}

function streamFromString(str: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new TextEncoder().encode(str))
      c.close()
    },
  })
}

interface SpawnSyncCounter {
  readonly commands: string[][]
  install: () => void
}

function createSpawnSyncCounter(handler: SpawnSyncHandler): SpawnSyncCounter {
  const commands: string[][] = []
  const spawnSyncMock = ((cmd: string[], opts?: unknown) => {
    commands.push(cmd)
    return handler(cmd, opts)
  }) as unknown as typeof Bun.spawnSync

  return {
    commands,
    install() {
      Bun.spawnSync = spawnSyncMock
    },
  }
}

function okResult(): SpawnSyncResult {
  return { exitCode: 0, stdout: Buffer.from(""), stderr: Buffer.from("") }
}

let tempDir = ""
let pdfPath = ""
let savedSpawnSync: typeof Bun.spawnSync
let savedSpawn: typeof Bun.spawn
let savedPath: string | undefined

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), "matrixx-pdf-availability-"))
  pdfPath = join(tempDir, "sample.pdf")
  writeFileSync(pdfPath, "%PDF-1.4\n")
})

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true })
})

beforeEach(() => {
  savedSpawnSync = Bun.spawnSync
  savedSpawn = Bun.spawn
  savedPath = process.env.PATH
  resetPythonAvailabilityCacheForTesting()
})

afterEach(() => {
  Bun.spawnSync = savedSpawnSync
  Bun.spawn = savedSpawn
  if (savedPath === undefined) {
    delete process.env.PATH
  } else {
    process.env.PATH = savedPath
  }
  resetPythonAvailabilityCacheForTesting()
})

function installSuccessfulSpawn(): { calls: number } {
  const counter = { calls: 0 }
  const spawnMock = (() => {
    counter.calls++
    return {
      exited: Promise.resolve(0),
      stdout: streamFromString(JSON.stringify({ images_found: 0, images: [] })),
      stderr: streamFromString(""),
    }
  }) as unknown as typeof Bun.spawn
  Bun.spawn = spawnMock
  return counter
}

describe("pdf_extract_figures python availability cache (T13)", () => {
  test("exports the reset seam", () => {
    expect(typeof resetPythonAvailabilityCacheForTesting).toBe("function")
    expect(typeof (pdfToolsModule as unknown as ResetSeamModule)._resetPythonAvailabilityCacheForTesting).toBe(
      "function",
    )
  })

  test("repeated execute calls with same PATH and spawnSync do not re-probe", async () => {
    //#given
    const spawnSync = createSpawnSyncCounter(() => okResult())
    spawnSync.install()
    const spawnCounter = installSuccessfulSpawn()
    const tools = createPdfExtractFiguresTool()

    //#when
    const first = await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    const afterFirst = spawnSync.commands.length
    const second = await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    const afterSecond = spawnSync.commands.length

    //#then
    expect(afterFirst).toBe(2)
    expect(afterSecond).toBe(2)
    expect(spawnSync.commands[0]).toEqual(["python3", "--version"])
    expect(spawnSync.commands[1]?.[0]).toBe("python3")
    expect(spawnSync.commands[1]?.[1]).toBe("-c")
    expect(JSON.parse(String(first)).images_found).toBe(0)
    expect(JSON.parse(String(second)).images_found).toBe(0)
    expect(spawnCounter.calls).toBe(2)
  })

  test("reassigning Bun.spawnSync forces a re-probe and refreshes the cached result", async () => {
    //#given
    const availableA = createSpawnSyncCounter(() => okResult())
    availableA.install()
    const spawnCounter = installSuccessfulSpawn()
    const tools = createPdfExtractFiguresTool()

    //#when
    const first = await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    expect(availableA.commands.length).toBe(2)

    const missingPythonB = createSpawnSyncCounter(() => ({
      exitCode: 1,
      stdout: Buffer.from(""),
      stderr: Buffer.from("command not found"),
    }))
    missingPythonB.install()
    const second = await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)

    availableA.install()
    const third = await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)

    //#then
    expect(JSON.parse(String(first)).images_found).toBe(0)
    expect(second).toBe(
      "Python3 is not available in PATH. Install Python 3.8+ to use this tool.",
    )
    expect(missingPythonB.commands.length).toBe(1)
    expect(JSON.parse(String(third)).images_found).toBe(0)
    expect(availableA.commands.length).toBe(4)
    expect(spawnCounter.calls).toBe(2)
  })

  test("PATH changes (including undefined) force a re-probe", async () => {
    //#given
    const spawnSync = createSpawnSyncCounter(() => okResult())
    spawnSync.install()
    installSuccessfulSpawn()
    const tools = createPdfExtractFiguresTool()

    //#when — PATH unset
    delete process.env.PATH
    await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    const afterUnset = spawnSync.commands.length

    //#when — PATH set to a concrete value
    process.env.PATH = "/tmp/matrixx-pdf-path-a"
    await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    const afterPathA = spawnSync.commands.length

    //#when — PATH changes again (same spawnSync identity)
    process.env.PATH = "/tmp/matrixx-pdf-path-b"
    await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    const afterPathB = spawnSync.commands.length

    //#then
    expect(afterUnset).toBe(2)
    expect(afterPathA).toBe(4)
    expect(afterPathB).toBe(6)
  })

  test("missing python returns the same message and is cached", async () => {
    //#given
    const spawnSync = createSpawnSyncCounter(() => ({
      exitCode: 1,
      stdout: Buffer.from(""),
      stderr: Buffer.from("command not found"),
    }))
    spawnSync.install()
    const tools = createPdfExtractFiguresTool()

    //#when
    const first = await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    const second = await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)

    //#then
    const expected = "Python3 is not available in PATH. Install Python 3.8+ to use this tool."
    expect(first).toBe(expected)
    expect(second).toBe(expected)
    expect(spawnSync.commands.length).toBe(1)
  })

  test("spawnSync throwing returns the Python3 message and is cached", async () => {
    //#given
    const spawnSync = createSpawnSyncCounter(() => {
      throw new Error("python3 not found")
    })
    spawnSync.install()
    const tools = createPdfExtractFiguresTool()

    //#when
    const first = await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    const second = await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)

    //#then
    const expected = "Python3 is not available in PATH. Install Python 3.8+ to use this tool."
    expect(first).toBe(expected)
    expect(second).toBe(expected)
    expect(spawnSync.commands.length).toBe(1)
  })

  test("missing PyMuPDF runs both probes and preserves the stderr message", async () => {
    //#given
    const spawnSync = createSpawnSyncCounter((cmd) => {
      if (cmd[1] === "--version") {
        return { exitCode: 0, stdout: Buffer.from("Python 3.11"), stderr: Buffer.from("") }
      }
      return {
        exitCode: 1,
        stdout: Buffer.from(""),
        stderr: Buffer.from("ModuleNotFoundError: No module named 'fitz'"),
      }
    })
    spawnSync.install()
    const tools = createPdfExtractFiguresTool()

    //#when
    const first = await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    const second = await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)

    //#then
    const expected =
      "PyMuPDF (fitz) is not installed. Install it with: pip install PyMuPDF\n" +
      "stderr: ModuleNotFoundError: No module named 'fitz'"
    expect(first).toBe(expected)
    expect(second).toBe(expected)
    expect(spawnSync.commands.length).toBe(2)
  })

  test("reset seam clears the cached success result", async () => {
    //#given
    const spawnSync = createSpawnSyncCounter(() => okResult())
    spawnSync.install()
    installSuccessfulSpawn()
    const tools = createPdfExtractFiguresTool()

    //#when
    await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    const beforeReset = spawnSync.commands.length
    resetPythonAvailabilityCacheForTesting()
    await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    const afterReset = spawnSync.commands.length

    //#then
    expect(beforeReset).toBe(2)
    expect(afterReset).toBe(4)
  })
})
