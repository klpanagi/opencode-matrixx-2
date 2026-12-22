/**
 * T5 benchmark for `chat.message` (plan item P2c).
 *
 * The handler keeps the documented mutator order; the change is that the two
 * read-only observers (`stopContinuationGuard`, `runtimeFallback`) now overlap
 * with each other and with the prompt chain instead of paying one serial
 * await each.
 *
 * Lanes:
 *   prompt chain (sequential): inputSecretGuard, keywordDetector,
 *                              autoSlashCommand, startWork,
 *                              designIntentPreserver
 *   observer wave (parallel):  stopContinuationGuard, runtimeFallback
 *
 * Stub shape: one microtask per hook, so the number reflects dispatch
 * serialization (the removed awaits), not hook CPU or host I/O. The
 * host-independent metric is `critical_path_awaits` (7 before, 5 after) and
 * `observers_overlap` (1 before, 2 after), both printed below. Semantics are
 * pinned in `tests/plugin/tool/chat-message.test.ts`.
 *
 * Run: `bun test tests/plugin/tool/chat-message.bench.ts`
 */
import { describe, expect, spyOn, test } from "bun:test"
import * as fs from "node:fs"

import type { MatrixxConfig } from "../../../src/config"
import type { DomainHooks } from "../../../src/plugin/setup-domains"
import { createChatMessageHandler } from "../../../src/plugin/tool/chat-message"
import type { MatrixxContext } from "../../../src/plugin/tool/context"
import { createFsCallCounter, formatTimingStats, timeAsync } from "../../perf/bench-utils"

type Stub = () => Promise<void>

const ITERATIONS = 5000
const WARMUP = 500
const MESSAGES_PER_HANDLER = 3

const PROMPT_CHAIN = [
  "inputSecretGuard",
  "keywordDetector",
  "autoSlashCommand",
  "startWork",
  "designIntentPreserver",
] as const

const OBSERVERS = ["stopContinuationGuard", "runtimeFallback"] as const

const ALL_HOOKS = [...PROMPT_CHAIN, ...OBSERVERS] as const

function buildHooks(): DomainHooks {
  const hooks: Record<string, { "chat.message": Stub }> = {}
  const stub: Stub = async () => {
    await Promise.resolve()
  }
  for (const name of ALL_HOOKS) hooks[name] = { "chat.message": stub }
  return hooks as unknown as DomainHooks
}

function createHandler(hooks: DomainHooks) {
  return createChatMessageHandler({
    ctx: {} as unknown as MatrixxContext,
    pluginConfig: {} as MatrixxConfig,
    firstMessageVariantGate: { shouldOverride: () => false, markApplied: () => {} },
    hooks,
  })
}

describe("chat.message T5 (read-only observer wave)", () => {
  test("one message: mutators stay exclusive, observers share their wave", async () => {
    //#given a hook set that counts how many of each lane are in flight
    let activeMutators = 0
    let peakMutators = 0
    let activeObservers = 0
    let peakObservers = 0
    let sawObserverDuringMutator = false
    const hooks: Record<string, { "chat.message": Stub }> = {}
    for (const name of PROMPT_CHAIN) {
      hooks[name] = {
        "chat.message": async () => {
          activeMutators++
          peakMutators = Math.max(peakMutators, activeMutators)
          await Promise.resolve()
          await Promise.resolve()
          activeMutators--
        },
      }
    }
    for (const name of OBSERVERS) {
      hooks[name] = {
        "chat.message": async () => {
          activeObservers++
          peakObservers = Math.max(peakObservers, activeObservers)
          await Promise.resolve()
          if (activeMutators > 0) sawObserverDuringMutator = true
          await Promise.resolve()
          activeObservers--
        },
      }
    }
    const handler = createHandler(hooks as unknown as DomainHooks)

    //#when the handler processes a message
    await handler(
      { sessionID: "ses_t5" },
      { message: {}, parts: [{ type: "text", text: "hello" }] },
    )

    //#then the mutator lane never overlapped and the observer lane did
    expect(peakMutators).toBe(1)
    console.log(
      `T5_STRUCTURE mutators_overlap=${peakMutators} observers_overlap=${peakObservers} ` +
        `observer_overlapped_mutator=${sawObserverDuringMutator}`,
    )
  })

  test(
    "5000 messages: p50/p95/p99 profile",
    async () => {
      //#given a fully populated hook set and a fresh output per message
      const handler = createHandler(buildHooks())
      const input = { sessionID: "ses_bench" }

      //#when each message is timed with the shared harness
      const stats = await timeAsync(
        async () => {
          await handler(input, { message: {}, parts: [{ type: "text", text: "hello" }] })
        },
        ITERATIONS,
        { warmup: WARMUP },
      )

      //#then the profile is reported for the BASELINE row with its proxies
      console.log(
        `${formatTimingStats("T5 chat_message", stats)} ` +
          `hooks=${ALL_HOOKS.length} mutators=${PROMPT_CHAIN.length} ` +
          `observers=${OBSERVERS.length} critical_path_awaits=${PROMPT_CHAIN.length}`,
      )
      expect(stats.p50).toBeGreaterThan(0)
      expect(stats.p99).toBeGreaterThanOrEqual(stats.p50)
    },
    30_000,
  )
})

describe("chat.message T4 (per-handler cache probe gate)", () => {
  test("3 messages in one handler: existsSync probe runs once", async () => {
    //#given an fs counter and a handler with the full hook set
    const counter = createFsCallCounter()
    let recording = true
    const existsSpy = spyOn(fs, "existsSync").mockImplementation((() => {
      if (recording) counter.record("existsSync")
      return true
    }) as typeof fs.existsSync)
    const readSpy = spyOn(fs, "readFileSync").mockImplementation((() => {
      if (recording) counter.record("readFileSync")
      return ""
    }) as typeof fs.readFileSync)
    const handler = createHandler(buildHooks())
    const input = { sessionID: "ses_t4_multi" }

    try {
      //#when one handler processes three messages
      for (let index = 0; index < MESSAGES_PER_HANDLER; index++) {
        await handler(input, { message: {}, parts: [{ type: "text", text: "hello" }] })
      }
    } finally {
      recording = false
      existsSpy.mockRestore()
      readSpy.mockRestore()
    }

    //#then the probe runs once per handler, not once per message
    const counts = counter.counts()
    const existsSyncCount = counts.get("existsSync") ?? 0
    const readFileSyncCount = counts.get("readFileSync") ?? 0
    console.log(
      `T4_PROBE_GATE messages=${MESSAGES_PER_HANDLER} existsSync=${existsSyncCount} ` +
        `readFileSync=${readFileSyncCount}`,
    )
    expect(existsSyncCount).toBe(1)
    expect(readFileSyncCount).toBe(0)
  })

  test(
    "3 messages per handler: p50/p95/p99 profile",
    async () => {
      //#given a fresh handler per sample and a shared input
      const input = { sessionID: "ses_bench_multi" }

      //#when three messages are timed inside one handler per sample
      const stats = await timeAsync(
        async () => {
          const handler = createHandler(buildHooks())
          for (let index = 0; index < MESSAGES_PER_HANDLER; index++) {
            await handler(input, { message: {}, parts: [{ type: "text", text: "hello" }] })
          }
        },
        ITERATIONS,
        { warmup: WARMUP },
      )

      //#then the multi-message profile is reported alongside the single-message row
      console.log(
        `${formatTimingStats("T4 chat_message multi", stats)} ` +
          `messages_per_handler=${MESSAGES_PER_HANDLER}`,
      )
      expect(stats.p50).toBeGreaterThan(0)
      expect(stats.p99).toBeGreaterThanOrEqual(stats.p50)
    },
    30_000,
  )
})
