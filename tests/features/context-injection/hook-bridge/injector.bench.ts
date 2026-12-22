/**
 * T10 benchmark for hook-bridge JSON message reads.
 *
 * Run with: `bun test ./tests/features/context-injection/hook-bridge/injector.bench.ts`
 *
 * Gates:
 *   - `findNearestMessageWithFields` reads each JSON file at most once
 *   - `resolveMessageContext` shares one readdir listing and one read per file
 *   - p50/p95/p99 recorded on a sparse-partial message directory
 */
import { afterAll, beforeAll, describe, expect, spyOn, test, vi } from "bun:test"
import * as fs from "node:fs"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { SessionContextCarrier } from "../../../../src/features/context-injection/hook-bridge"
import {
  findNearestMessageWithFields,
  resolveMessageContext,
} from "../../../../src/features/context-injection/hook-bridge"
import { createFsCallCounter, formatTimingStats, time, timeAsync } from "../../../perf/bench-utils"

const mockIsSqliteBackend = vi.fn()

vi.mock("../../../../src/shared/config/opencode-storage-detection", () => ({
  isSqliteBackend: mockIsSqliteBackend,
  resetSqliteBackendCache: () => {},
}))

const MESSAGE_COUNT = 16
const ITERS = 300
const WARMUP = 30

const tempDirs: string[] = []
let messageDir = ""

function buildMessageDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "hook-bridge-t10-bench-"))
  tempDirs.push(dir)
  for (let index = 1; index <= MESSAGE_COUNT; index++) {
    const name = `msg_${String(index).padStart(3, "0")}.json`
    const payload = index === 1 ? { agent: "oldest-agent" } : {}
    writeFileSync(join(dir, name), JSON.stringify(payload))
  }
  return dir
}

interface ReadCounts {
  readdirSync: number
  readFileSync: number
  maxReadsPerFile: number
}

async function measureReads(fn: () => void | Promise<void>): Promise<ReadCounts> {
  const counter = createFsCallCounter()
  const readdirSpy = spyOn(fs, "readdirSync")
  const readFileSpy = spyOn(fs, "readFileSync")
  try {
    await fn()
    for (const _call of readdirSpy.mock.calls) counter.record("readdirSync")
    const readsByFile = new Map<string, number>()
    for (const call of readFileSpy.mock.calls) {
      counter.record("readFileSync")
      const file = String(call[0])
      readsByFile.set(file, (readsByFile.get(file) ?? 0) + 1)
    }
    const counts = counter.counts()
    return {
      readdirSync: counts.get("readdirSync") ?? 0,
      readFileSync: counts.get("readFileSync") ?? 0,
      maxReadsPerFile: Math.max(0, ...readsByFile.values()),
    }
  } finally {
    readFileSpy.mockRestore()
    readdirSpy.mockRestore()
  }
}

describe("T10 hook-bridge single-pass message reads", () => {
  beforeAll(() => {
    mockIsSqliteBackend.mockReturnValue(false)
    messageDir = buildMessageDir()
  })

  afterAll(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
    vi.clearAllMocks()
  })

  test("findNearestMessageWithFields: each JSON file read at most once", async () => {
    //#given a message directory whose only useful message is the oldest partial match
    //#when the nearest lookup is measured
    let nearest: ReturnType<typeof findNearestMessageWithFields> = null
    const counts = await measureReads(() => {
      nearest = findNearestMessageWithFields(messageDir)
    })

    //#then one listing and one read per file produce the result
    console.log(
      `T10_NEAREST_COUNT files=${MESSAGE_COUNT} readdirSync=${counts.readdirSync} ` +
        `readFileSync=${counts.readFileSync} max_reads_per_file=${counts.maxReadsPerFile}`,
    )
    expect(nearest?.agent).toBe("oldest-agent")
    expect(counts.readdirSync).toBe(1)
    expect(counts.readFileSync).toBe(MESSAGE_COUNT)
    expect(counts.maxReadsPerFile).toBe(1)
  })

  test("resolveMessageContext: shared listing and read pass on JSON path", async () => {
    //#given a message directory whose only useful message is the oldest partial match
    //#when resolveMessageContext is measured
    let context: Awaited<ReturnType<typeof resolveMessageContext>> | null = null
    const counts = await measureReads(async () => {
      context = await resolveMessageContext(
        "ses_t10_bench",
        {} as SessionContextCarrier,
        messageDir,
      )
    })

    //#then one listing and one read per file serve both nearest and first-agent
    console.log(
      `T10_RESOLVE_COUNT files=${MESSAGE_COUNT} readdirSync=${counts.readdirSync} ` +
        `readFileSync=${counts.readFileSync} max_reads_per_file=${counts.maxReadsPerFile}`,
    )
    expect(context).toEqual({
      prevMessage: { agent: "oldest-agent" },
      firstMessageAgent: "oldest-agent",
    })
    expect(counts.readdirSync).toBe(1)
    expect(counts.readFileSync).toBe(MESSAGE_COUNT)
    expect(counts.maxReadsPerFile).toBe(1)
  })

  test(
    "findNearestMessageWithFields sparse-partial: p50/p95/p99 profile",
    () => {
      //#given a sparse-partial message directory
      //#when the nearest lookup is timed
      const stats = time(() => findNearestMessageWithFields(messageDir), ITERS, {
        warmup: WARMUP,
      })

      //#then the timing profile is reported with the fixed message count
      console.log(
        `${formatTimingStats("T10 findNearest sparse-partial", stats)} files=${MESSAGE_COUNT}`,
      )
      expect(stats.p50).toBeGreaterThan(0)
      expect(stats.p99).toBeGreaterThanOrEqual(stats.p50)
    },
    30_000,
  )

  test(
    "resolveMessageContext sparse-partial: p50/p95/p99 profile",
    async () => {
      //#given a sparse-partial message directory
      //#when resolveMessageContext is timed
      const stats = await timeAsync(
        async () => {
          await resolveMessageContext("ses_t10_timing", {} as SessionContextCarrier, messageDir)
        },
        ITERS,
        { warmup: WARMUP },
      )

      //#then the timing profile is reported with the fixed message count
      console.log(
        `${formatTimingStats("T10 resolveMessageContext sparse-partial", stats)} files=${MESSAGE_COUNT}`,
      )
      expect(stats.p50).toBeGreaterThan(0)
      expect(stats.p99).toBeGreaterThanOrEqual(stats.p50)
    },
    30_000,
  )
})
