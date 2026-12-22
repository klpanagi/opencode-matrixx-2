import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import * as fs from "node:fs"
import { homedir } from "node:os"
import * as path from "node:path"
import { join, resolve } from "node:path"
import {
  _openCodeConfigDirCacheSizeForTesting,
  _resetOpenCodeConfigDirCacheForTesting,
  getOpenCodeConfigDir,
  TAURI_APP_IDENTIFIER,
  TAURI_APP_IDENTIFIER_DEV,
} from "../../../src/shared/config/opencode-config-dir"

const ENV_KEYS = ["APPDATA", "XDG_CONFIG_HOME", "OPENCODE_CONFIG_DIR"] as const

describe("opencode-config-dir memoization", () => {
  let originalPlatform: NodeJS.Platform
  let originalEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    originalPlatform = process.platform
    originalEnv = {}
    for (const key of ENV_KEYS) {
      originalEnv[key] = process.env[key]
    }
    _resetOpenCodeConfigDirCacheForTesting()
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
    _resetOpenCodeConfigDirCacheForTesting()
  })

  test("exports the reset and cache-size test seams", () => {
    //#given the memoized module
    //#when the test seams are read
    //#then both are functions
    expect(typeof _resetOpenCodeConfigDirCacheForTesting).toBe("function")
    expect(typeof _openCodeConfigDirCacheSizeForTesting).toBe("function")
  })

  test("repeated pure CLI call is memoized without re-running path resolution", () => {
    //#given opencode CLI on Linux with no config-dir env override
    Object.defineProperty(process, "platform", { value: "linux" })
    delete process.env.OPENCODE_CONFIG_DIR
    delete process.env.XDG_CONFIG_HOME

    const joinSpy = spyOn(path, "join")
    try {
      //#when getOpenCodeConfigDir is called twice with identical inputs
      const first = getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })
      expect(first).toBe(join(homedir(), ".config", "opencode"))
      expect(_openCodeConfigDirCacheSizeForTesting()).toBe(1)

      joinSpy.mockClear()
      const second = getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })

      //#then the second call is served from the cache without joining paths
      expect(second).toBe(first)
      expect(joinSpy.mock.calls.length).toBe(0)
      expect(_openCodeConfigDirCacheSizeForTesting()).toBe(1)
    } finally {
      joinSpy.mockRestore()
    }
  })

  test("repeated pure tauri call with checkExisting false is memoized", () => {
    //#given opencode-desktop on Linux without a legacy probe
    Object.defineProperty(process, "platform", { value: "linux" })
    delete process.env.OPENCODE_CONFIG_DIR
    delete process.env.XDG_CONFIG_HOME

    const joinSpy = spyOn(path, "join")
    try {
      //#when getOpenCodeConfigDir is called twice with identical inputs
      const first = getOpenCodeConfigDir({
        binary: "opencode-desktop",
        version: "1.0.200",
        checkExisting: false,
      })
      joinSpy.mockClear()
      const second = getOpenCodeConfigDir({
        binary: "opencode-desktop",
        version: "1.0.200",
        checkExisting: false,
      })

      //#then the second call is served from the cache
      expect(second).toBe(first)
      expect(joinSpy.mock.calls.length).toBe(0)
      expect(second).toBe(join(homedir(), ".config", TAURI_APP_IDENTIFIER))
      expect(_openCodeConfigDirCacheSizeForTesting()).toBe(1)
    } finally {
      joinSpy.mockRestore()
    }
  })

  test("changing OPENCODE_CONFIG_DIR after a call returns the new path", () => {
    //#given a cached Linux CLI resolution
    Object.defineProperty(process, "platform", { value: "linux" })
    delete process.env.XDG_CONFIG_HOME
    process.env.OPENCODE_CONFIG_DIR = "/custom/first"
    const first = getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })

    //#when OPENCODE_CONFIG_DIR changes
    process.env.OPENCODE_CONFIG_DIR = "/custom/second"
    const second = getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })

    //#then the new env value is observed and cached separately
    expect(first).toBe(resolve("/custom/first"))
    expect(second).toBe(resolve("/custom/second"))
    expect(_openCodeConfigDirCacheSizeForTesting()).toBe(2)
  })

  test("changing XDG_CONFIG_HOME after a call returns the new path", () => {
    //#given a cached Linux CLI default
    Object.defineProperty(process, "platform", { value: "linux" })
    delete process.env.OPENCODE_CONFIG_DIR
    process.env.XDG_CONFIG_HOME = "/xdg/first"
    const first = getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })

    //#when XDG_CONFIG_HOME changes
    process.env.XDG_CONFIG_HOME = "/xdg/second"
    const second = getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })

    //#then the new env value is observed and cached separately
    expect(first).toBe(join("/xdg/first", "opencode"))
    expect(second).toBe(join("/xdg/second", "opencode"))
    expect(_openCodeConfigDirCacheSizeForTesting()).toBe(2)
  })

  test("changing platform after a call returns the new path", () => {
    //#given a cached Linux tauri resolution
    Object.defineProperty(process, "platform", { value: "linux" })
    delete process.env.XDG_CONFIG_HOME
    const first = getOpenCodeConfigDir({
      binary: "opencode-desktop",
      version: "1.0.200",
      checkExisting: false,
    })

    //#when platform changes to macOS
    Object.defineProperty(process, "platform", { value: "darwin" })
    const second = getOpenCodeConfigDir({
      binary: "opencode-desktop",
      version: "1.0.200",
      checkExisting: false,
    })

    //#then the platform-specific macOS path is returned
    expect(first).toBe(join(homedir(), ".config", TAURI_APP_IDENTIFIER))
    expect(second).toBe(join(homedir(), "Library", "Application Support", TAURI_APP_IDENTIFIER))
    expect(second).not.toBe(first)
    expect(_openCodeConfigDirCacheSizeForTesting()).toBe(2)
  })

  test("version is part of the cache key", () => {
    //#given a cached production tauri resolution
    Object.defineProperty(process, "platform", { value: "linux" })
    delete process.env.XDG_CONFIG_HOME
    const prod = getOpenCodeConfigDir({
      binary: "opencode-desktop",
      version: "1.0.200",
      checkExisting: false,
    })

    //#when the version is a dev build
    const dev = getOpenCodeConfigDir({
      binary: "opencode-desktop",
      version: "1.0.0-dev",
      checkExisting: false,
    })

    //#then dev resolves to the dev identifier
    expect(prod).toBe(join(homedir(), ".config", TAURI_APP_IDENTIFIER))
    expect(dev).toBe(join(homedir(), ".config", TAURI_APP_IDENTIFIER_DEV))
    expect(_openCodeConfigDirCacheSizeForTesting()).toBe(2)
  })

  test("win32 CLI with OPENCODE_CONFIG_DIR is pure and cached", () => {
    //#given Windows CLI with an explicit config dir override
    Object.defineProperty(process, "platform", { value: "win32" })
    process.env.OPENCODE_CONFIG_DIR = "/custom/win"
    const existsSpy = spyOn(fs, "existsSync")
    try {
      //#when the same call is made twice
      const first = getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })
      existsSpy.mockClear()
      const second = getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })

      //#then no fs probe happens and the entry is cached
      expect(first).toBe(resolve("/custom/win"))
      expect(second).toBe(first)
      expect(existsSpy.mock.calls.length).toBe(0)
      expect(_openCodeConfigDirCacheSizeForTesting()).toBe(1)
    } finally {
      existsSpy.mockRestore()
    }
  })

  test("win32 CLI without OPENCODE_CONFIG_DIR probes on every call and is not cached", () => {
    //#given Windows CLI without an override and no config files at first
    Object.defineProperty(process, "platform", { value: "win32" })
    delete process.env.OPENCODE_CONFIG_DIR
    process.env.APPDATA = "/custom/appdata"

    const crossPlatformDir = join(homedir(), ".config", "opencode")
    const appdataDir = join("/custom/appdata", "opencode")
    const appdataConfig = join(appdataDir, "opencode.json")
    const legacyConfig = join(crossPlatformDir, "opencode.json")
    let appdataExists = false

    const existsSpy = spyOn(fs, "existsSync").mockImplementation(
      (target: string) =>
        (target === appdataConfig && appdataExists) || (target === legacyConfig && false),
    )
    try {
      //#when files change between calls
      const first = getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })
      const firstProbeCount = existsSpy.mock.calls.length
      appdataExists = true
      const second = getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })

      //#then the second call re-probes and observes the new file
      expect(first).toBe(crossPlatformDir)
      expect(second).toBe(appdataDir)
      expect(firstProbeCount).toBe(2)
      expect(existsSpy.mock.calls.length).toBe(4)
      expect(_openCodeConfigDirCacheSizeForTesting()).toBe(0)
    } finally {
      existsSpy.mockRestore()
    }
  })

  test("tauri checkExisting legacy probe re-probes after file change and is not cached", () => {
    //#given opencode-desktop on Linux with no legacy config present
    Object.defineProperty(process, "platform", { value: "linux" })
    delete process.env.OPENCODE_CONFIG_DIR
    delete process.env.XDG_CONFIG_HOME

    const legacyDir = join(homedir(), ".config", "opencode")
    const legacyConfig = join(legacyDir, "opencode.json")
    const legacyConfigC = join(legacyDir, "opencode.jsonc")
    let legacyExists = false

    const existsSpy = spyOn(fs, "existsSync").mockImplementation((target: string) =>
      legacyExists && (target === legacyConfig || target === legacyConfigC),
    )
    try {
      //#when the legacy file appears between calls
      const first = getOpenCodeConfigDir({
        binary: "opencode-desktop",
        version: "1.0.200",
        checkExisting: true,
      })
      const firstProbeCount = existsSpy.mock.calls.length
      legacyExists = true
      const second = getOpenCodeConfigDir({
        binary: "opencode-desktop",
        version: "1.0.200",
        checkExisting: true,
      })

      //#then the fs-dependent branch re-probes and switches to legacy
      expect(first).toBe(join(homedir(), ".config", TAURI_APP_IDENTIFIER))
      expect(second).toBe(legacyDir)
      expect(firstProbeCount).toBe(2)
      expect(existsSpy.mock.calls.length).toBe(3)
      expect(_openCodeConfigDirCacheSizeForTesting()).toBe(0)
    } finally {
      existsSpy.mockRestore()
    }
  })

  test("reset seam clears cached entries", () => {
    //#given the cache holds a pure-branch entry
    Object.defineProperty(process, "platform", { value: "linux" })
    delete process.env.OPENCODE_CONFIG_DIR
    delete process.env.XDG_CONFIG_HOME
    getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })
    expect(_openCodeConfigDirCacheSizeForTesting()).toBe(1)

    //#when the reset seam is called
    _resetOpenCodeConfigDirCacheForTesting()

    //#then the cache is empty and the next call recomputes
    expect(_openCodeConfigDirCacheSizeForTesting()).toBe(0)
    const joinSpy = spyOn(path, "join")
    try {
      const result = getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })
      expect(result).toBe(join(homedir(), ".config", "opencode"))
      expect(joinSpy.mock.calls.length).toBeGreaterThan(0)
      expect(_openCodeConfigDirCacheSizeForTesting()).toBe(1)
    } finally {
      joinSpy.mockRestore()
    }
  })

  test("cache size stays bounded and evicts the oldest entry", () => {
    //#given a Linux CLI with OPENCODE_CONFIG_DIR set
    Object.defineProperty(process, "platform", { value: "linux" })
    delete process.env.XDG_CONFIG_HOME

    const expectedFirst = resolve("/custom/cache-0")
    const resolveSpy = spyOn(path, "resolve")
    try {
      //#when 300 distinct keys are resolved
      for (let i = 0; i < 300; i++) {
        process.env.OPENCODE_CONFIG_DIR = `/custom/cache-${i}`
        getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })
      }

      //#then the cache never exceeds its bound
      expect(_openCodeConfigDirCacheSizeForTesting()).toBeLessThanOrEqual(256)
      expect(_openCodeConfigDirCacheSizeForTesting()).toBe(256)

      //#and the oldest entry was evicted while the newest remains cached
      resolveSpy.mockClear()
      process.env.OPENCODE_CONFIG_DIR = "/custom/cache-0"
      expect(getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })).toBe(expectedFirst)
      expect(resolveSpy.mock.calls.length).toBe(1)

      resolveSpy.mockClear()
      process.env.OPENCODE_CONFIG_DIR = "/custom/cache-299"
      getOpenCodeConfigDir({ binary: "opencode", version: "1.0.200" })
      expect(resolveSpy.mock.calls.length).toBe(0)
    } finally {
      resolveSpy.mockRestore()
    }
  })
})
