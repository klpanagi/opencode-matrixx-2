/**
 * T6 benchmark for `getOpenCodeConfigDir` pure-branch memoization.
 *
 * Run with: `bun test ./tests/shared/config/opencode-config-dir.bench.ts`
 *
 * Gates:
 *   - pure CLI (non-win32) and tauri `checkExisting: false` branches perform
 *     ZERO filesystem calls (host-independent gate)
 *   - fs-dependent branches (win32 CLI without OPENCODE_CONFIG_DIR, tauri
 *     `checkExisting: true`) still probe `existsSync` on every call
 */
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import * as fs from "node:fs"
import { getOpenCodeConfigDir } from "../../../src/shared/config/opencode-config-dir"
import * as configDirModule from "../../../src/shared/config/opencode-config-dir"
import { createFsCallCounter, formatTimingStats, time } from "../../perf/bench-utils"

const ITERS = 1000
const ENV_KEYS = ["APPDATA", "XDG_CONFIG_HOME", "OPENCODE_CONFIG_DIR"] as const

type CacheTestSeams = {
  _resetOpenCodeConfigDirCacheForTesting?: () => void
}

const seams = configDirModule as unknown as CacheTestSeams

function tryResetCache(): void {
  seams._resetOpenCodeConfigDirCacheForTesting?.()
}

describe("getOpenCodeConfigDir memoization bench", () => {
  let originalPlatform: NodeJS.Platform
  let originalEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    originalPlatform = process.platform
    originalEnv = {}
    for (const key of ENV_KEYS) {
      originalEnv[key] = process.env[key]
    }
    tryResetCache()
  })

  afterEach(() => {
    Object.defineProperty(process, "platform", { value: originalPlatform })
    for (const key of ENV_KEYS) {
      const value = originalEnv[key]
      if (value !== undefined) {
        process.env[key] = value
      } else {
        delete process.env[key]
      }
    }
    tryResetCache()
  })

  test("pure CLI branch (non-win32): 0 fs calls", () => {
    //#given opencode CLI on Linux with no config-dir env override
    Object.defineProperty(process, "platform", { value: "linux" })
    delete process.env.OPENCODE_CONFIG_DIR
    delete process.env.XDG_CONFIG_HOME

    const spy = spyOn(fs, "existsSync")
    try {
      tryResetCache()
      getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })
      spy.mockClear()

      //#when repeated calls are timed
      const stats = time(
        () => getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" }),
        ITERS,
      )

      //#then the pure branch performs no fs calls
      const counter = createFsCallCounter()
      for (let i = 0; i < spy.mock.calls.length; i++) counter.record("existsSync")
      console.log(formatTimingStats("T6_CONFIG_DIR_CLI_PURE", stats))
      console.log(`T6_CONFIG_DIR_CLI_PURE fs_ops=${counter.total} iters=${ITERS}`)
      expect(counter.total).toBe(0)
    } finally {
      spy.mockRestore()
    }
  })

  test("pure tauri branch (checkExisting: false): 0 fs calls", () => {
    //#given opencode-desktop on Linux with no legacy probe
    Object.defineProperty(process, "platform", { value: "linux" })
    delete process.env.OPENCODE_CONFIG_DIR
    delete process.env.XDG_CONFIG_HOME

    const spy = spyOn(fs, "existsSync")
    try {
      tryResetCache()
      getOpenCodeConfigDir({ binary: "opencode-desktop", version: "1.0.200", checkExisting: false })
      spy.mockClear()

      //#when repeated calls are timed
      const stats = time(
        () =>
          getOpenCodeConfigDir({
            binary: "opencode-desktop",
            version: "1.0.200",
            checkExisting: false,
          }),
        ITERS,
      )

      //#then the pure branch performs no fs calls
      const counter = createFsCallCounter()
      for (let i = 0; i < spy.mock.calls.length; i++) counter.record("existsSync")
      console.log(formatTimingStats("T6_CONFIG_DIR_TAURI_PURE", stats))
      console.log(`T6_CONFIG_DIR_TAURI_PURE fs_ops=${counter.total} iters=${ITERS}`)
      expect(counter.total).toBe(0)
    } finally {
      spy.mockRestore()
    }
  })

  test("fs-dependent win32 CLI branch: probes existsSync every call", () => {
    //#given opencode CLI on Windows with no OPENCODE_CONFIG_DIR override
    Object.defineProperty(process, "platform", { value: "win32" })
    delete process.env.OPENCODE_CONFIG_DIR
    delete process.env.APPDATA

    const counter = createFsCallCounter()
    const spy = spyOn(fs, "existsSync").mockImplementation(() => {
      counter.record("existsSync")
      return false
    })
    try {
      tryResetCache()

      //#when repeated calls are timed
      const stats = time(
        () => getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" }),
        ITERS,
      )

      //#then each call probes the two Windows config files
      console.log(formatTimingStats("T6_CONFIG_DIR_CLI_WIN32", stats))
      console.log(`T6_CONFIG_DIR_CLI_WIN32 fs_ops=${counter.total} iters=${ITERS}`)
      expect(counter.total).toBe((stats.iters + stats.warmupIters) * 2)
    } finally {
      spy.mockRestore()
    }
  })

  test("fs-dependent tauri legacy probe branch: probes existsSync every call", () => {
    //#given opencode-desktop on Linux with the default legacy probe
    Object.defineProperty(process, "platform", { value: "linux" })
    delete process.env.OPENCODE_CONFIG_DIR
    delete process.env.XDG_CONFIG_HOME

    const counter = createFsCallCounter()
    const spy = spyOn(fs, "existsSync").mockImplementation(() => {
      counter.record("existsSync")
      return false
    })
    try {
      tryResetCache()

      //#when repeated calls are timed
      const stats = time(
        () => getOpenCodeConfigDir({ binary: "opencode-desktop", version: "1.0.200", checkExisting: true }),
        ITERS,
      )

      //#then each call still probes opencode.json and opencode.jsonc
      console.log(formatTimingStats("T6_CONFIG_DIR_TAURI_PROBE", stats))
      console.log(`T6_CONFIG_DIR_TAURI_PROBE fs_ops=${counter.total} iters=${ITERS}`)
      expect(counter.total).toBe((stats.iters + stats.warmupIters) * 2)
    } finally {
      spy.mockRestore()
    }
  })
})
