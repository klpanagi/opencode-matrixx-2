/**
 * T8 (P3) bench for `session-memory` batched append.
 *
 * Two rows over a 10-entry batch:
 *   - `T8_loop_10`: 10 sequential `appendMemoryEntry` calls — the pre-change
 *     hook flush path (10 locks + 10 appendFileSync writes).
 *   - `T8_batch_10`: one `appendMemoryEntries` call — the post-change hook
 *     flush path (1 lock + 1 appendFileSync write).
 *
 * Each row logs the deterministic fs/lock call counts alongside the
 * p50/p95/p99 timing from `tests/perf/bench-utils.ts`. Run with:
 * `bun test ./tests/features/session-memory/storage.bench.ts`
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test"
import * as fs from "node:fs"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as storage from "../../../src/features/session-memory/storage"
import { appendMemoryEntries, appendMemoryEntry, type MemoryEntryInput } from "../../../src/features/session-memory/storage"
import { formatTimingStats, time } from "../../perf/bench-utils"

const BATCH_SIZE = 10
const LOOP_ITERS = 150

function makeInputs(prefix: string): MemoryEntryInput[] {
  return Array.from({ length: BATCH_SIZE }, (_, i) => ({
    id: `${prefix}-${i}`,
    sessionId: "ses-bench",
    messageId: `call-${i}`,
    scope: "session" as const,
    pinned: false,
    removed: false,
    text: `output number ${i} with enough words`,
  }))
}

interface CallCounts {
  appendFileSync: number
  acquireLock: number
}

function countCalls(operation: () => void): CallCounts {
  const appendSpy = spyOn(fs, "appendFileSync")
  const lockSpy = spyOn(storage, "acquireLock")
  try {
    operation()
    return {
      appendFileSync: appendSpy.mock.calls.length,
      acquireLock: lockSpy.mock.calls.length,
    }
  } finally {
    appendSpy.mockRestore()
    lockSpy.mockRestore()
  }
}

describe("session-memory batched append (T8)", () => {
  const dirs: string[] = []

  function makeDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix))
    dirs.push(dir)
    return dir
  }

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  test("per-entry loop path (before): 10 locks + 10 appendFileSync writes", () => {
    //#given
    const dir = makeDir("mem-bench-loop-")
    let counter = 0

    //#when
    const counts = countCalls(() => {
      for (const input of makeInputs("loop")) {
        appendMemoryEntry(input, dir)
      }
    })
    const stats = time(() => {
      const prefix = `loop-${counter++}`
      for (const input of makeInputs(prefix)) {
        appendMemoryEntry(input, dir)
      }
    }, LOOP_ITERS)

    //#then
    console.log(
      formatTimingStats(
        `T8_loop_10 appendFileSync=${counts.appendFileSync} acquireLock=${counts.acquireLock}`,
        stats,
      ),
    )
    expect(counts.appendFileSync).toBe(BATCH_SIZE)
    expect(counts.acquireLock).toBe(BATCH_SIZE)
  })

  test("batched path (after): 1 lock + 1 appendFileSync write", () => {
    //#given
    const dir = makeDir("mem-bench-batch-")
    let counter = 0

    //#when
    const counts = countCalls(() => {
      appendMemoryEntries(makeInputs("batch"), dir)
    })
    const stats = time(() => {
      appendMemoryEntries(makeInputs(`batch-${counter++}`), dir)
    }, LOOP_ITERS)

    //#then
    console.log(
      formatTimingStats(
        `T8_batch_10 appendFileSync=${counts.appendFileSync} acquireLock=${counts.acquireLock}`,
        stats,
      ),
    )
    expect(counts.appendFileSync).toBe(1)
    expect(counts.acquireLock).toBe(1)
  })
})
