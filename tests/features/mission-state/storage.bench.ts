/**
 * T12 — findOraclePlans stat-hoist bench.
 *
 * Two rows over a 16-plan fixture:
 *   - `T12_LEGACY_STATS`: a local copy of the pre-change comparator that
 *     stats both operands on every comparison.
 *   - `T12_HOISTED_STATS`: the source `findOraclePlans` decorate-and-sort path.
 *
 * Run with: `bun test ./tests/features/mission-state/storage.bench.ts`
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test"
import * as fs from "node:fs"
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { findOraclePlans } from "../../../src/features/mission-state/storage"
import { formatTimingStats, time } from "../../perf/bench-utils"

const PLAN_COUNT = 16
const ITERS = 500
const ARCHIVE_DIR = "_archive"
const cjsFs = createRequire(import.meta.url)("node:fs") as typeof import("node:fs")

function legacyFindOraclePlans(directory: string): string[] {
  const plansDir = join(directory, ".matrixx", "plans")
  if (!fs.existsSync(plansDir)) return []
  try {
    const files = fs.readdirSync(plansDir)
    return files
      .filter((f) => f !== ARCHIVE_DIR && f.endsWith(".md"))
      .map((f) => join(plansDir, f))
      .sort((a, b) => {
        const aStat = cjsFs.statSync(a)
        const bStat = cjsFs.statSync(b)
        return bStat.mtimeMs - aStat.mtimeMs
      })
  } catch {
    return []
  }
}

function makeFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), "find-oracle-plans-bench-"))
  const plansDir = join(dir, ".matrixx", "plans")
  mkdirSync(plansDir, { recursive: true })
  for (let i = 0; i < PLAN_COUNT; i++) {
    const planPath = join(plansDir, `plan-${String(i).padStart(2, "0")}.md`)
    writeFileSync(planPath, "- [ ] task", "utf-8")
    const mtimeMs = 1_700_000_000_000 + ((i * 7) % PLAN_COUNT) * 1000
    utimesSync(planPath, new Date(mtimeMs), new Date(mtimeMs))
  }
  return dir
}

interface StatMeasurement {
  calls: number
  distinct: number
  result: string[]
}

// The legacy comparator uses require("node:fs") while source uses the ESM
// import, so spy on both module views and aggregate the call logs.
function measureStats(operation: () => string[]): StatMeasurement {
  const esmSpy = spyOn(fs, "statSync")
  const cjsSpy = spyOn(cjsFs, "statSync")
  try {
    const result = operation()
    const paths = [...esmSpy.mock.calls, ...cjsSpy.mock.calls].map((call) => String(call[0]))
    return { calls: paths.length, distinct: new Set(paths).size, result }
  } finally {
    esmSpy.mockRestore()
    cjsSpy.mockRestore()
  }
}

describe("findOraclePlans stat hoist (T12)", () => {
  const dirs: string[] = []

  function fixture(): string {
    const dir = makeFixture()
    dirs.push(dir)
    return dir
  }

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  test("legacy comparator (before): >N stat calls", () => {
    //#given
    const dir = fixture()

    //#when
    const measured = measureStats(() => legacyFindOraclePlans(dir))
    const stats = time(() => legacyFindOraclePlans(dir), ITERS)

    //#then
    console.log(
      formatTimingStats(
        `T12_LEGACY_STATS plans=${PLAN_COUNT} statSync=${measured.calls} distinct=${measured.distinct}`,
        stats,
      ),
    )
    expect(measured.calls).toBeGreaterThan(PLAN_COUNT)
    expect(measured.distinct).toBe(PLAN_COUNT)
  })

  test("hoisted decorator (after): exactly N stat calls", () => {
    //#given
    const dir = fixture()

    //#when
    const measured = measureStats(() => findOraclePlans(dir))
    const stats = time(() => findOraclePlans(dir), ITERS)

    //#then
    console.log(
      formatTimingStats(
        `T12_HOISTED_STATS plans=${PLAN_COUNT} statSync=${measured.calls} distinct=${measured.distinct}`,
        stats,
      ),
    )
    expect(measured.calls).toBe(PLAN_COUNT)
    expect(measured.distinct).toBe(PLAN_COUNT)
    expect(measured.result).toHaveLength(PLAN_COUNT)
  })
})
