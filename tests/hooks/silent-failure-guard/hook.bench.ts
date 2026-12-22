/**
 * T7 (P2) bench for `silent-failure-guard` matcher precompile + single stat.
 *
 * Three rows exercise the handler's pre-scan probe:
 *   - `T7_matcher_miss`: non-finance Python path — only the finance matcher runs
 *     (no filesystem calls), isolating the per-call glob recompilation cost.
 *   - `T7_finance_missing`: finance Python path that does not exist — matcher
 *     plus the stat probe (ENOENT returns silently).
 *   - `T7_finance_scan`: existing finance Python file with no findings — full
 *     handler path including the reused scanner.
 *
 * The handler has no `await` before returning, so all work completes
 * synchronously inside the timed callback; `time()` therefore measures the full
 * handler body. Run with:
 * `bun test ./tests/hooks/silent-failure-guard/hook.bench.ts`
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { createSilentFailureGuardHook } from "../../../src/hooks/silent-failure-guard"
import { formatTimingStats, time } from "../../perf/bench-utils"

const MATCHER_MISS_ITERS = 3000
const FINANCE_MISSING_ITERS = 1500
const FINANCE_SCAN_ITERS = 300
const BENCH_PREFIX = "silent-failure-guard-bench-"

type GuardHook = ReturnType<typeof createSilentFailureGuardHook>

interface BenchOutput {
  title: string
  output: string
  metadata: { filePath: string }
}

let root = ""
let hook: GuardHook
let nonFinanceOutput: BenchOutput
let missingFinanceOutput: BenchOutput
let scanOutput: BenchOutput

function writeBenchFile(relPath: string, content: string): string {
  const fullPath = join(root, relPath)
  mkdirSync(dirname(fullPath), { recursive: true })
  writeFileSync(fullPath, content)
  return fullPath
}

function editOutput(filePath: string): BenchOutput {
  return { title: filePath, output: "ok", metadata: { filePath } }
}

function runGuard(output: BenchOutput): BenchOutput {
  // Handler body is fully synchronous (no await before return).
  void hook["tool.execute.after"](
    { tool: "edit", sessionID: "ses_bench", callID: "bench" },
    output,
  )
  return output
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), BENCH_PREFIX))
  hook = createSilentFailureGuardHook({ directory: root } as never)

  const nonFinancePath = writeBenchFile("src/util.py", "x = 1\n")
  const missingFinancePath = join(root, "pipeline", "missing.py")
  const scanPath = writeBenchFile("price_publisher/feed.py", "x = 1\n")

  nonFinanceOutput = editOutput(nonFinancePath)
  missingFinanceOutput = editOutput(missingFinancePath)
  scanOutput = editOutput(scanPath)
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("silent-failure-guard pre-scan probe (T7)", () => {
  test("matcher miss: non-finance path stays a no-op", () => {
    //#when
    const stats = time(() => runGuard(nonFinanceOutput), MATCHER_MISS_ITERS)

    //#then
    console.log(formatTimingStats("T7_matcher_miss", stats))
    expect(nonFinanceOutput.output).toBe("ok")
  })

  test("finance missing path: matcher hit + ENOENT probe stays silent", () => {
    //#when
    const stats = time(() => runGuard(missingFinanceOutput), FINANCE_MISSING_ITERS)

    //#then
    console.log(formatTimingStats("T7_finance_missing", stats))
    expect(missingFinanceOutput.output).toBe("ok")
  })

  test("finance scan path: existing clean file is scanned without findings", () => {
    //#when
    const stats = time(() => runGuard(scanOutput), FINANCE_SCAN_ITERS)

    //#then
    console.log(formatTimingStats("T7_finance_scan", stats))
    expect(scanOutput.output).toBe("ok")
  })
})
