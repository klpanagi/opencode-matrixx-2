/**
 * T13 benchmark for `pdf_extract_figures` Python-availability memoization.
 *
 * Run with: `bun test ./tests/tools/pdf-extract-figures/tools.bench.ts`
 *
 * The execute path fails at the availability check (python3 missing, mocked
 * `Bun.spawnSync` returning exit 1), so the measured work is argument
 * validation + the availability probe with no child-process or temp-file
 * overhead. Gates:
 *   - repeat execute calls on the same (PATH, Bun.spawnSync) perform ZERO
 *     `Bun.spawnSync` probes
 *   - repeat execute p50/p95/p99 recorded via tests/perf/bench-utils.ts
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MatrixxToolContext } from "../../../src/shared/tool/define-tool"
import { createPdfExtractFiguresTool } from "../../../src/tools/pdf-extract-figures/tools"
import { formatTimingStats, time } from "../../perf/bench-utils"

const ITERS = 2000
const REPEAT_CALLS = 100

const mockContext = { sessionID: "test-session" } as MatrixxToolContext

function makeSpawnSyncCounter(): {
  readonly calls: () => number
  install: () => void
} {
  let calls = 0
  const spawnSyncMock = (() => {
    calls++
    return {
      exitCode: 1,
      stdout: Buffer.from(""),
      stderr: Buffer.from("command not found"),
    }
  }) as unknown as typeof Bun.spawnSync

  return {
    calls: () => calls,
    install() {
      Bun.spawnSync = spawnSyncMock
    },
  }
}

let tempDir = ""
let pdfPath = ""
let savedSpawnSync: typeof Bun.spawnSync
let savedPath: string | undefined

describe("T13 pdf_extract_figures python availability memo", () => {
  beforeAll(() => {
    tempDir = mkdtempSync(join(tmpdir(), "matrixx-pdf-availability-bench-"))
    pdfPath = join(tempDir, "sample.pdf")
    writeFileSync(pdfPath, "%PDF-1.4\n")
  })

  afterAll(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  beforeEach(() => {
    savedSpawnSync = Bun.spawnSync
    savedPath = process.env.PATH
  })

  afterEach(() => {
    Bun.spawnSync = savedSpawnSync
    if (savedPath === undefined) {
      delete process.env.PATH
    } else {
      process.env.PATH = savedPath
    }
  })

  test("repeat execute calls on the same key perform zero spawnSync probes", async () => {
    const spawnSync = makeSpawnSyncCounter()
    spawnSync.install()
    const tools = createPdfExtractFiguresTool()

    const warm = await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    const afterWarm = spawnSync.calls()

    for (let i = 0; i < REPEAT_CALLS; i++) {
      await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)
    }
    const repeatCalls = spawnSync.calls() - afterWarm

    console.log(
      `T13_REPEAT_COUNT cold_spawnSync=${afterWarm} repeat_spawnSync=${repeatCalls} ` +
        `repeat_iters=${REPEAT_CALLS}`,
    )
    expect(warm).toContain("Python3")
    expect(afterWarm).toBe(1)
    expect(repeatCalls).toBe(0)
  })

  test("repeat execute latency on the same key", async () => {
    const spawnSync = makeSpawnSyncCounter()
    spawnSync.install()
    const tools = createPdfExtractFiguresTool()

    await tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext)

    const stats = time(
      () => tools.pdf_extract_figures.execute({ file_path: pdfPath }, mockContext),
      ITERS,
    )

    console.log(formatTimingStats("T13 warm execute", stats))
    expect(stats.iters).toBe(ITERS)
  })
})
