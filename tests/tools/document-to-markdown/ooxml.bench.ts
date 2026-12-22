/**
 * T11 bench for ooxml `attribute()` lookup (per-call RegExp -> deterministic scan).
 *
 * Run with: `bun test ./tests/tools/document-to-markdown/ooxml.bench.ts`
 *
 * Gate:
 *   - `attribute()` constructs ZERO RegExp instances per call (counted with a
 *     wrapped global RegExp over COUNT_CALLS lookups).
 *   - p50/p95/p99 recorded via tests/perf/bench-utils.ts; each sample runs
 *     BATCH_CALLS lookups over a worksheet cell token.
 */
import { describe, expect, test } from "bun:test"
import { attribute } from "../../../src/tools/document-to-markdown/backends/ooxml"
import { formatTimingStats, time } from "../../perf/bench-utils"

const COUNT_CALLS = 1000
const BATCH_CALLS = 5000
const ITERS = 200
const TOKEN = '<c r="A1" s="1" t="s">'

function countRegExpConstructions(run: () => void): number {
  const originalRegExp = globalThis.RegExp
  let constructions = 0
  const countingRegExp = new Proxy(originalRegExp, {
    construct(target, args) {
      constructions += 1
      return Reflect.construct(target, args)
    },
    apply(target, thisArg, args) {
      constructions += 1
      return Reflect.apply(target, thisArg, args)
    },
  })
  globalThis.RegExp = countingRegExp as RegExpConstructor
  try {
    run()
  } finally {
    globalThis.RegExp = originalRegExp
  }
  return constructions
}

function checksumLookups(calls: number): number {
  let checksum = 0
  for (let i = 0; i < calls; i++) {
    checksum += attribute(TOKEN, "t")?.length ?? 0
  }
  return checksum
}

describe("ooxml attribute lookup (T11)", () => {
  test("attribute() constructs zero RegExp per lookup", () => {
    //#given a cell token with t="s"
    //#when lookup runs under a counting RegExp wrapper
    let result: string | undefined
    const constructions = countRegExpConstructions(() => {
      for (let i = 0; i < COUNT_CALLS; i++) {
        result = attribute(TOKEN, "t")
      }
    })

    //#then
    console.log(
      `T11_OOXML_ATTRIBUTE regexp_constructions=${constructions} calls=${COUNT_CALLS} per_call=${constructions / COUNT_CALLS}`,
    )
    expect(result).toBe("s")
    expect(constructions).toBe(0)
  })

  test("attribute() lookup timing", () => {
    //#given/ #when repeated lookups timed in batches
    const checksum = checksumLookups(BATCH_CALLS)
    const stats = time(() => checksumLookups(BATCH_CALLS), ITERS)

    //#then
    console.log(formatTimingStats("T11_OOXML_ATTRIBUTE_BATCH", stats))
    console.log(
      `T11_OOXML_ATTRIBUTE calls_per_sample=${BATCH_CALLS} p50_us_per_call=${((stats.p50 / BATCH_CALLS) * 1000).toFixed(4)} p95_us_per_call=${((stats.p95 / BATCH_CALLS) * 1000).toFixed(4)} p99_us_per_call=${((stats.p99 / BATCH_CALLS) * 1000).toFixed(4)}`,
    )
    expect(checksum).toBe(BATCH_CALLS)
    expect(attribute(TOKEN, "t")).toBe("s")
  })
})
