/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import * as fs from "node:fs"
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { MEMORY_LOCK_FILE_NAME, type MemoryEntryInput } from "../../../src/features/session-memory"
import * as storage from "../../../src/features/session-memory/storage"
import {
  acquireLock,
  appendMemoryEntries,
  getMemoryDir,
  getMemoryFilePath,
  readMemoryEntries,
} from "../../../src/features/session-memory/storage"
import { createSessionMemoryHook } from "../../../src/hooks/session-memory/index"
import * as injectionNotifier from "../../../src/shared/policy/injection-notifier"
import { resetInjectionNotifier } from "../../../src/shared/policy/injection-notifier"
import * as loggerModule from "../../../src/shared/runtime/logger"

function makeInput(id: string, text: string, sessionId = "s-batch"): MemoryEntryInput {
  return {
    id,
    sessionId,
    messageId: `msg-${id}`,
    scope: "session",
    pinned: false,
    removed: false,
    text,
  }
}

function makeInputs(count: number, prefix = "mem"): MemoryEntryInput[] {
  return Array.from({ length: count }, (_, i) => makeInput(`${prefix}-${i}`, `entry number ${i}`))
}

function hashSnippet(value: string): string {
  let hash = 5381
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0
  }
  return (hash >>> 0).toString(16)
}

describe("session-memory batched append (T8)", () => {
  let root: string
  const restores: Array<() => void> = []

  beforeEach(() => {
    root = join(tmpdir(), `mem-batch-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    mkdirSync(root, { recursive: true })
    resetInjectionNotifier()
  })

  afterEach(() => {
    for (const restore of restores.splice(0)) restore()
    if (existsSync(root)) rmSync(root, { recursive: true, force: true })
  })

  function track(spy: { mockRestore: () => void }): void {
    restores.push(() => spy.mockRestore())
  }

  test("#given 10 entries #when appendMemoryEntries runs #then one lock and one appendFileSync write all lines", () => {
    //#given
    const inputs = makeInputs(10)
    const lockSpy = spyOn(storage, "acquireLock")
    const appendSpy = spyOn(fs, "appendFileSync")
    track(lockSpy)
    track(appendSpy)

    //#when
    const written = appendMemoryEntries(inputs, root)

    //#then
    expect(written).toHaveLength(10)
    expect(written.map((entry) => entry.id)).toEqual(inputs.map((input) => input.id))
    expect(lockSpy).toHaveBeenCalledTimes(1)
    expect(appendSpy).toHaveBeenCalledTimes(1)
    expect(appendSpy.mock.calls[0]?.[0]).toBe(getMemoryFilePath(root))
    expect(existsSync(join(getMemoryDir(root), MEMORY_LOCK_FILE_NAME))).toBe(false)

    const raw = readFileSync(getMemoryFilePath(root), "utf-8")
    const lines = raw.trim().split("\n")
    expect(lines).toHaveLength(10)
    for (const line of lines) {
      expect(() => JSON.parse(line)).not.toThrow()
    }
    const stored = readMemoryEntries(root)
    expect(stored).toHaveLength(10)
    expect(stored[0]?.chars).toBe("entry number 0".length)
  })

  test("#given mixed synthetic and normal entries #when appendMemoryEntries runs #then synthetic entries are skipped", () => {
    //#given
    const inputs: MemoryEntryInput[] = [
      makeInput("normal-1", "plain output"),
      makeInput("synthetic-1", "<system-reminder>injected</system-reminder>"),
      makeInput("normal-2", "second plain output"),
      makeInput("synthetic-2", "<task-notification>done</task-notification>"),
    ]

    //#when
    const written = appendMemoryEntries(inputs, root)

    //#then
    expect(written.map((entry) => entry.id)).toEqual(["normal-1", "normal-2"])
    const stored = readMemoryEntries(root)
    expect(stored.map((entry) => entry.id)).toEqual(["normal-1", "normal-2"])
  })

  test("#given all entries synthetic #when appendMemoryEntries runs #then it returns empty with no lock or write", () => {
    //#given
    const inputs = [
      makeInput("synthetic-1", "<system-reminder>one</system-reminder>"),
      makeInput("synthetic-2", "<task-notification>two</task-notification>"),
    ]
    const lockSpy = spyOn(storage, "acquireLock")
    const appendSpy = spyOn(fs, "appendFileSync")
    track(lockSpy)
    track(appendSpy)

    //#when
    const written = appendMemoryEntries(inputs, root)

    //#then
    expect(written).toEqual([])
    expect(lockSpy).toHaveBeenCalledTimes(0)
    expect(appendSpy).toHaveBeenCalledTimes(0)
    expect(existsSync(getMemoryFilePath(root))).toBe(false)
  })

  test("#given a pre-acquired lock #when appendMemoryEntries runs #then it logs once, writes nothing, and returns empty", () => {
    //#given
    const dir = getMemoryDir(root)
    mkdirSync(dir, { recursive: true })
    const holder = acquireLock(dir)
    expect(holder.acquired).toBe(true)
    const logSpy = spyOn(loggerModule, "log").mockImplementation(() => {})
    const appendSpy = spyOn(fs, "appendFileSync")
    track(logSpy)
    track(appendSpy)
    restores.push(() => holder.release())

    //#when
    const written = appendMemoryEntries(makeInputs(3), root)

    //#then
    expect(written).toEqual([])
    expect(appendSpy).toHaveBeenCalledTimes(0)
    expect(logSpy).toHaveBeenCalledTimes(1)
    expect(String(logSpy.mock.calls[0]?.[0])).toContain("appendMemoryEntries lock contention")
    expect(existsSync(getMemoryFilePath(root))).toBe(false)
  })

  test("#given a pre-acquired lock and an existing memory file #when appendMemoryEntries runs #then the file is untouched", () => {
    //#given
    const dir = getMemoryDir(root)
    mkdirSync(dir, { recursive: true })
    const holder = acquireLock(dir)
    const file = getMemoryFilePath(root)
    fs.writeFileSync(file, "", "utf-8")
    const mtimeBefore = statSync(file).mtimeMs

    //#when
    const written = appendMemoryEntries(makeInputs(2, "contended"), root)

    //#then
    expect(written).toEqual([])
    expect(statSync(file).mtimeMs).toBe(mtimeBefore)
    expect(readFileSync(file, "utf-8")).toBe("")
    holder.release()
  })

  test("#given staged hook entries #when flush runs #then it calls appendMemoryEntries once, writes once, removes pending, and notifies with the same hash", async () => {
    //#given
    const sessionID = "ses-batch-hook"
    const ctx = {
      directory: root,
      client: { tui: { showToast: async () => ({}) } },
    } as never
    const hook = createSessionMemoryHook(ctx, {
      memory: { enabled: true, ignoreToolPrefixes: ["ctx_"] } as never,
      directory: root,
    })
    const steps = [
      { tool: "Read", callID: "call-1", output: "first file contents" },
      { tool: "Read", callID: "call-2", output: "second file contents" },
      { tool: "Read", callID: "call-3", output: "third file contents" },
    ]
    for (const step of steps) {
      await hook["tool.execute.after"](
        { tool: step.tool, sessionID, callID: step.callID },
        { title: "t", output: step.output, metadata: {} },
      )
    }
    expect(hook.pendingCount()).toBe(3)

    const batchSpy = spyOn(storage, "appendMemoryEntries")
    const appendSpy = spyOn(fs, "appendFileSync")
    const notifySpy = spyOn(injectionNotifier, "notifyInjection").mockResolvedValue(undefined)
    track(batchSpy)
    track(appendSpy)
    track(notifySpy)

    //#when
    hook.flush(sessionID)

    //#then
    expect(hook.pendingCount()).toBe(0)
    expect(batchSpy).toHaveBeenCalledTimes(1)
    const batchInputs = batchSpy.mock.calls[0]?.[0] as MemoryEntryInput[]
    expect(batchInputs.map((entry) => entry.id)).toEqual(["call-1", "call-2", "call-3"])
    expect(batchSpy.mock.calls[0]?.[1]).toBe(root)
    expect(appendSpy).toHaveBeenCalledTimes(1)
    expect(readMemoryEntries(root)).toHaveLength(3)

    expect(notifySpy).toHaveBeenCalledTimes(1)
    const options = notifySpy.mock.calls[0]?.[1]
    const expectedHash = hashSnippet(
      steps.map((step) => step.output).join("|").slice(0, 4000),
    )
    expect(options?.sessionID).toBe(sessionID)
    expect(options?.injector).toBe("session-memory")
    expect(options?.title).toBe("Context injection")
    expect(options?.message).toBe("Session memory saved")
    expect(options?.hash).toBe(expectedHash)
  })
})
