/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, spyOn, test, vi } from "bun:test"
import * as fs from "node:fs"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { SessionContextCarrier } from "../../../../src/features/context-injection/hook-bridge"
import {
  findFirstMessageWithAgent,
  findNearestMessageWithFields,
  resolveMessageContext,
} from "../../../../src/features/context-injection/hook-bridge"

const mockIsSqliteBackend = vi.fn()

vi.mock("../../../../src/shared/config/opencode-storage-detection", () => ({
  isSqliteBackend: mockIsSqliteBackend,
  resetSqliteBackendCache: () => {},
}))

describe("hook-bridge single-pass JSON message reads", () => {
  const tempDirs: string[] = []

  beforeEach(() => {
    mockIsSqliteBackend.mockReturnValue(false)
  })

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
    vi.clearAllMocks()
  })

  function makeMessageDir(files: Record<string, unknown> = {}): string {
    const dir = mkdtempSync(join(tmpdir(), "hook-bridge-single-pass-"))
    tempDirs.push(dir)
    for (const [name, payload] of Object.entries(files)) {
      writeFileSync(join(dir, name), JSON.stringify(payload))
    }
    return dir
  }

  test("findNearestMessageWithFields reads each JSON file at most once for partial matches", () => {
    //#given a message directory where no message has all required fields
    const dir = makeMessageDir({
      "msg_001.json": { agent: "oldest-agent" },
      "msg_002.json": { agent: "middle-agent" },
      "msg_003.json": { agent: "newest-agent" },
    })

    //#when the nearest lookup runs
    let result: ReturnType<typeof findNearestMessageWithFields> = null
    const readdirSpy = spyOn(fs, "readdirSync")
    const readFileSpy = spyOn(fs, "readFileSync")
    try {
      result = findNearestMessageWithFields(dir)

      //#then each file is read at most once and the newest partial wins
      expect(result?.agent).toBe("newest-agent")
      expect(readdirSpy).toHaveBeenCalledTimes(1)
      expect(readFileSpy).toHaveBeenCalledTimes(3)
      const readsByFile = new Map<string, number>()
      for (const call of readFileSpy.mock.calls) {
        const file = String(call[0])
        readsByFile.set(file, (readsByFile.get(file) ?? 0) + 1)
      }
      expect([...readsByFile.values()].every((count) => count <= 1)).toBe(true)
    } finally {
      readFileSpy.mockRestore()
      readdirSpy.mockRestore()
    }
  })

  test("findNearestMessageWithFields returns immediately on the first full match in reverse order", () => {
    //#given the newest message is complete and an older complete message exists
    const dir = makeMessageDir({
      "msg_001.json": { agent: "older-full", model: { providerID: "p1", modelID: "m1" } },
      "msg_002.json": { agent: "newer-full", model: { providerID: "p2", modelID: "m2" } },
    })

    //#when the nearest lookup runs
    let result: ReturnType<typeof findNearestMessageWithFields> = null
    const readdirSpy = spyOn(fs, "readdirSync")
    const readFileSpy = spyOn(fs, "readFileSync")
    try {
      result = findNearestMessageWithFields(dir)

      //#then the newest full match is returned without reading the older file
      expect(result?.agent).toBe("newer-full")
      expect(readFileSpy).toHaveBeenCalledTimes(1)
      expect(readdirSpy).toHaveBeenCalledTimes(1)
    } finally {
      readFileSpy.mockRestore()
      readdirSpy.mockRestore()
    }
  })

  test("full match in an older file wins over a newer partial match", () => {
    //#given an older complete message and a newer partial message
    const dir = makeMessageDir({
      "msg_001.json": { agent: "full-agent", model: { providerID: "anthropic", modelID: "claude" } },
      "msg_002.json": { agent: "partial-agent" },
    })

    //#when the nearest lookup runs
    let result: ReturnType<typeof findNearestMessageWithFields> = null
    const readdirSpy = spyOn(fs, "readdirSync")
    const readFileSpy = spyOn(fs, "readFileSync")
    try {
      result = findNearestMessageWithFields(dir)

      //#then the older full match wins and each file is read at most once
      expect(result).toEqual({
        agent: "full-agent",
        model: { providerID: "anthropic", modelID: "claude" },
      })
      expect(readFileSpy).toHaveBeenCalledTimes(2)
      const readsByFile = new Map<string, number>()
      for (const call of readFileSpy.mock.calls) {
        const file = String(call[0])
        readsByFile.set(file, (readsByFile.get(file) ?? 0) + 1)
      }
      expect([...readsByFile.values()].every((count) => count <= 1)).toBe(true)
    } finally {
      readFileSpy.mockRestore()
      readdirSpy.mockRestore()
    }
  })

  test("missing message directory returns null", async () => {
    //#given a message directory path that does not exist
    const dir = join(tmpdir(), `hook-bridge-missing-${process.pid}-${Date.now()}`)

    //#when the JSON lookups run
    //#then they return null without throwing
    expect(findNearestMessageWithFields(dir)).toBeNull()
    expect(findFirstMessageWithAgent(dir)).toBeNull()
    expect(await resolveMessageContext("ses_missing", {} as SessionContextCarrier, dir)).toEqual({
      prevMessage: null,
      firstMessageAgent: null,
    })
  })

  test("findFirstMessageWithAgent returns the oldest agent from ascending order", () => {
    //#given messages whose agents differ and the oldest message has no agent
    const dir = makeMessageDir({
      "msg_001.json": { model: { providerID: "p", modelID: "m" } },
      "msg_002.json": { agent: "oldest-agent" },
      "msg_003.json": { agent: "newer-agent" },
    })

    //#when the first-agent lookup runs
    let result: string | null = null
    const readdirSpy = spyOn(fs, "readdirSync")
    const readFileSpy = spyOn(fs, "readFileSync")
    try {
      result = findFirstMessageWithAgent(dir)

      //#then the oldest message carrying an agent is returned
      expect(result).toBe("oldest-agent")
      expect(readdirSpy).toHaveBeenCalledTimes(1)
      expect(readFileSpy).toHaveBeenCalledTimes(2)
    } finally {
      readFileSpy.mockRestore()
      readdirSpy.mockRestore()
    }
  })

  test("resolveMessageContext shares one listing and one read pass for JSON messages", async () => {
    //#given a message directory with partial messages only
    const dir = makeMessageDir({
      "msg_001.json": { agent: "oldest-agent" },
      "msg_002.json": { agent: "middle-agent" },
      "msg_003.json": { agent: "newest-agent" },
    })

    //#when resolveMessageContext runs on the JSON path
    let context: Awaited<ReturnType<typeof resolveMessageContext>> | null = null
    const readdirSpy = spyOn(fs, "readdirSync")
    const readFileSpy = spyOn(fs, "readFileSync")
    try {
      context = await resolveMessageContext("ses_shared", {} as SessionContextCarrier, dir)

      //#then one listing and one read per file produce both results
      expect(context).toEqual({
        prevMessage: { agent: "newest-agent" },
        firstMessageAgent: "oldest-agent",
      })
      expect(readdirSpy).toHaveBeenCalledTimes(1)
      expect(readFileSpy).toHaveBeenCalledTimes(3)
      const readsByFile = new Map<string, number>()
      for (const call of readFileSpy.mock.calls) {
        const file = String(call[0])
        readsByFile.set(file, (readsByFile.get(file) ?? 0) + 1)
      }
      expect([...readsByFile.values()].every((count) => count <= 1)).toBe(true)
    } finally {
      readFileSpy.mockRestore()
      readdirSpy.mockRestore()
    }
  })

  test("resolveMessageContext preserves full-over-partial precedence with oldest agent", async () => {
    //#given an older full message and a newer partial message
    const dir = makeMessageDir({
      "msg_001.json": {
        agent: "oldest-full",
        model: { providerID: "anthropic", modelID: "claude" },
      },
      "msg_002.json": { agent: "newest-partial" },
    })

    //#when resolveMessageContext runs on the JSON path
    let context: Awaited<ReturnType<typeof resolveMessageContext>> | null = null
    const readdirSpy = spyOn(fs, "readdirSync")
    try {
      context = await resolveMessageContext("ses_precedence", {} as SessionContextCarrier, dir)

      //#then the older full message wins for nearest and the oldest agent wins for first
      expect(context).toEqual({
        prevMessage: {
          agent: "oldest-full",
          model: { providerID: "anthropic", modelID: "claude" },
        },
        firstMessageAgent: "oldest-full",
      })
      expect(readdirSpy).toHaveBeenCalledTimes(1)
    } finally {
      readdirSpy.mockRestore()
    }
  })

  test("sqlite backend short-circuits JSON lookups without filesystem calls", async () => {
    //#given the SQLite backend is active and a populated JSON message directory exists
    mockIsSqliteBackend.mockReturnValue(true)
    const dir = makeMessageDir({
      "msg_001.json": {
        agent: "agent",
        model: { providerID: "provider", modelID: "model" },
      },
    })

    //#when the JSON lookups and resolveMessageContext run
    const readdirSpy = spyOn(fs, "readdirSync")
    const readFileSpy = spyOn(fs, "readFileSync")
    try {
      const nearest = findNearestMessageWithFields(dir)
      const firstAgent = findFirstMessageWithAgent(dir)
      const context = await resolveMessageContext("ses_sqlite", {} as SessionContextCarrier, dir)

      //#then they return null results and never touch the JSON message files
      expect(nearest).toBeNull()
      expect(firstAgent).toBeNull()
      expect(context).toEqual({ prevMessage: null, firstMessageAgent: null })
      expect(readdirSpy).toHaveBeenCalledTimes(0)
      expect(readFileSpy).toHaveBeenCalledTimes(0)
    } finally {
      readFileSpy.mockRestore()
      readdirSpy.mockRestore()
    }
  })
})
