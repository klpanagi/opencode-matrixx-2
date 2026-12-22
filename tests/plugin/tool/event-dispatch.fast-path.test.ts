/// <reference types="bun-types" />
import { describe, expect, it } from "bun:test"
import type { V2Event } from "../../../src/plugin/tool/context"
import { createEventDispatcher } from "../../../src/plugin/tool/event-dispatch"

type LogEntry = { message: string; data?: unknown }

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

interface ManualSource {
  subscribe: (options: { signal: AbortSignal }) => AsyncIterable<V2Event>
  push: (event: V2Event) => void
}

/** Subscription whose events are pushed by the test and whose next() stays
 * pending until either an event arrives or the signal aborts. */
function createManualSource(onPull?: (index: number) => void): ManualSource {
  const pending: V2Event[] = []
  let waiting: ((result: IteratorResult<V2Event>) => void) | undefined
  let pullIndex = 0
  let aborted = false

  function deliver(result: IteratorResult<V2Event>): void {
    const resolve = waiting
    waiting = undefined
    resolve?.(result)
  }

  function push(event: V2Event): void {
    if (waiting) {
      const resolve = waiting
      waiting = undefined
      resolve({ value: event, done: false })
      return
    }
    pending.push(event)
  }

  function subscribe(options: { signal: AbortSignal }): AsyncIterable<V2Event> {
    options.signal.addEventListener(
      "abort",
      () => {
        aborted = true
        deliver({ value: undefined, done: true })
      },
      { once: true },
    )
    if (options.signal.aborted) {
      aborted = true
      deliver({ value: undefined, done: true })
    }
    return {
      [Symbol.asyncIterator]() {
        return {
          next(): Promise<IteratorResult<V2Event>> {
            onPull?.(pullIndex)
            pullIndex += 1
            if (aborted) return Promise.resolve({ value: undefined, done: true })
            const event = pending.shift()
            if (event) return Promise.resolve({ value: event, done: false })
            return new Promise<IteratorResult<V2Event>>((resolve) => {
              waiting = resolve
            })
          },
        }
      },
    }
  }

  return { subscribe, push }
}

async function drainMicrotasks(count = 12): Promise<void> {
  for (let step = 0; step < count; step += 1) await Promise.resolve()
}

async function waitUntil(condition: () => boolean, limit = 200): Promise<boolean> {
  for (let attempt = 0; attempt < limit && !condition(); attempt += 1) {
    await Promise.resolve()
  }
  return condition()
}

describe("createEventDispatcher empty-chain fast path", () => {
  it("acquires the in-flight slot synchronously for the first event on a session chain", async () => {
    //#given - a dispatcher capped at one session and two different-key events
    const order: string[] = []
    const capLogs: LogEntry[] = []
    const firstHandler = createDeferred<void>()
    let handlerCalls = 0
    const dispatcher = createEventDispatcher({
      handler: async (event) => {
        const data = event.data as { sessionID: string }
        order.push(`handler:${data.sessionID}`)
        handlerCalls += 1
        if (handlerCalls === 1) await firstHandler.promise
      },
      guard: async (_label, fn) => fn(),
      log: (message, data) => {
        if (message === "[matrixx] event dispatch concurrency cap reached") {
          capLogs.push({ message, data })
          order.push("cap-reached")
        }
      },
      maxInFlightSessions: 1,
    })
    const source = createManualSource((index) => order.push(`pull:${index}`))
    source.push({ type: "session.idle", data: { sessionID: "ses_first" } })
    source.push({ type: "session.idle", data: { sessionID: "ses_second" } })

    //#when - the pump pulls both events on empty chains
    const controller = new AbortController()
    dispatcher.start(source.subscribe, controller.signal)
    let ticksUntilCap = -1
    for (let step = 0; step < 8 && ticksUntilCap < 0; step += 1) {
      await Promise.resolve()
      if (capLogs.length > 0) ticksUntilCap = step
    }
    const capIndex = order.indexOf("cap-reached")
    const nextPullIndex = order.indexOf("pull:2")

    firstHandler.resolve()
    dispatcher.stop()
    controller.abort()
    await drainMicrotasks(4)

    //#then - the second event hits the cap synchronously, before the pump
    // asks the source for a third event; the pre-fast-path chain deferred the
    // run by an extra microtask and logged after pull:2
    expect(ticksUntilCap).toBe(1)
    expect(capIndex).toBeGreaterThanOrEqual(0)
    expect(capIndex).toBeLessThan(nextPullIndex)
    expect(capLogs[0]?.data).toEqual({
      inFlightSessions: 1,
      maxInFlightSessions: 1,
      capWaits: 1,
      session: "ses_second",
    })
  })

  it("serializes a second concurrent event for the same session behind the first", async () => {
    //#given - two events for one session whose first handler is held open
    const order: string[] = []
    const gate = createDeferred<void>()
    let handlerCalls = 0
    const dispatcher = createEventDispatcher({
      handler: async (event) => {
        const data = event.data as { label: string }
        handlerCalls += 1
        order.push(`start:${data.label}`)
        if (handlerCalls === 1) await gate.promise
        order.push(`end:${data.label}`)
      },
      guard: async (_label, fn) => fn(),
    })
    const source = createManualSource()
    source.push({ type: "session.idle", data: { sessionID: "ses_same", label: "first" } })
    source.push({ type: "session.idle", data: { sessionID: "ses_same", label: "second" } })

    //#when - both events enter the pump and the first is still running
    const controller = new AbortController()
    dispatcher.start(source.subscribe, controller.signal)
    const firstStarted = await waitUntil(() => order.includes("start:first"))
    await drainMicrotasks(6)
    const orderWhileFirstHeld = [...order]

    gate.resolve()
    const bothEnded = await waitUntil(
      () => order.filter((entry) => entry.startsWith("end:")).length === 2,
    )
    dispatcher.stop()
    controller.abort()

    //#then - the second event starts only after the first handler finishes
    expect(firstStarted).toBe(true)
    expect(orderWhileFirstHeld).toEqual(["start:first"])
    expect(bothEnded).toBe(true)
    expect(order).toEqual(["start:first", "end:first", "start:second", "end:second"])
  })

  it("cleans up the session chain entry after settle so the next event takes the fast path", async () => {
    //#given - a capped dispatcher that has fully settled one event for a session
    const order: string[] = []
    const gate = createDeferred<void>()
    let handlerCalls = 0
    const dispatcher = createEventDispatcher({
      handler: async (event) => {
        const data = event.data as { sessionID: string }
        handlerCalls += 1
        order.push(`handler:${data.sessionID}`)
        if (handlerCalls === 2) await gate.promise
      },
      guard: async (_label, fn) => fn(),
      log: (message) => {
        if (message === "[matrixx] event dispatch concurrency cap reached") {
          order.push("cap-reached")
        }
      },
      maxInFlightSessions: 1,
    })
    const source = createManualSource((index) => order.push(`pull:${index}`))
    const controller = new AbortController()
    source.push({ type: "session.idle", data: { sessionID: "ses_cleanup" } })
    dispatcher.start(source.subscribe, controller.signal)
    const firstDelivered = await waitUntil(() => dispatcher.stats().delivered === 1)
    await drainMicrotasks(16)

    //#when - the settled session sends a held event, followed by another session
    order.length = 0
    source.push({ type: "session.idle", data: { sessionID: "ses_cleanup" } })
    source.push({ type: "session.idle", data: { sessionID: "ses_other" } })
    const secondStarted = await waitUntil(() => order.includes("handler:ses_cleanup"))
    const capped = await waitUntil(() => order.includes("cap-reached"))
    const capIndex = order.indexOf("cap-reached")
    const thirdPullIndex = order.indexOf("pull:3")

    gate.resolve()
    dispatcher.stop()
    controller.abort()
    await drainMicrotasks(6)

    //#then - with the entry deleted the second event acquires its slot before
    // the pump pulls again; a stale entry would defer the cap log past pull:3
    expect(firstDelivered).toBe(true)
    expect(secondStarted).toBe(true)
    expect(capped).toBe(true)
    expect(capIndex).toBeGreaterThanOrEqual(0)
    expect(capIndex).toBeLessThan(thirdPullIndex)
  })

  it("skips queued events once stop() is called", async () => {
    //#given - two same-session events where the first handler is held open
    const calls: string[] = []
    const pulls: number[] = []
    const gate = createDeferred<void>()
    const dispatcher = createEventDispatcher({
      handler: async (event) => {
        const data = event.data as { label: string }
        calls.push(data.label)
        if (data.label === "first") await gate.promise
      },
      guard: async (_label, fn) => fn(),
    })
    const source = createManualSource((index) => pulls.push(index))
    source.push({ type: "session.idle", data: { sessionID: "ses_stop", label: "first" } })
    source.push({ type: "session.idle", data: { sessionID: "ses_stop", label: "second" } })
    const controller = new AbortController()
    dispatcher.start(source.subscribe, controller.signal)
    const firstQueued = await waitUntil(
      () => calls.includes("first") && pulls.includes(2),
    )

    //#when - the dispatcher stops while the second event waits on the chain
    dispatcher.stop()
    gate.resolve()
    await drainMicrotasks(16)
    controller.abort()

    //#then - the queued event never reaches the handler and is not delivered
    expect(firstQueued).toBe(true)
    expect(calls).toEqual(["first"])
    expect(dispatcher.stats().delivered).toBe(1)
  })

  it("logs a handler error, keeps stats shape, and still cleans up the chain", async () => {
    //#given - a handler that throws for the first of two same-session events
    const calls: string[] = []
    const logs: LogEntry[] = []
    const dispatcher = createEventDispatcher({
      handler: async (event) => {
        const data = event.data as { label: string }
        calls.push(data.label)
        if (data.label === "boom") throw new Error("boom")
      },
      guard: async (_label, fn) => fn(),
      log: (message, data) => {
        logs.push({ message, data })
      },
    })
    const source = createManualSource()
    source.push({ type: "session.idle", data: { sessionID: "ses_err", label: "boom" } })
    source.push({ type: "session.idle", data: { sessionID: "ses_err", label: "after-error" } })
    const controller = new AbortController()
    dispatcher.start(source.subscribe, controller.signal)
    const ranAfterError = await waitUntil(() => calls.includes("after-error"))
    await drainMicrotasks(12)

    //#then - the failure is logged, stats keeps its three-key shape, and the
    // settled chain is removed so a third event still runs
    const errorLog = logs.find((entry) => entry.message === "[matrixx] event dispatch error")
    expect(ranAfterError).toBe(true)
    expect(errorLog?.data).toEqual({
      type: "session.idle",
      session: "ses_err",
      error: "boom",
    })
    expect(Object.keys(dispatcher.stats()).sort()).toEqual([
      "attempts",
      "consecutiveFailures",
      "delivered",
    ])
    expect(dispatcher.stats().delivered).toBe(1)
    expect(
      logs.filter((entry) => entry.message === "[matrixx] event dispatch pump cleanup error"),
    ).toEqual([])

    source.push({ type: "session.idle", data: { sessionID: "ses_err", label: "third" } })
    const thirdRan = await waitUntil(() => calls.includes("third"))
    dispatcher.stop()
    controller.abort()
    expect(thirdRan).toBe(true)
    expect(calls).toEqual(["boom", "after-error", "third"])
  })
})
