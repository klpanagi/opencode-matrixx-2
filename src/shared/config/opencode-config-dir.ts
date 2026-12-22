import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"

export type OpenCodeBinaryType = "opencode" | "opencode-desktop"

export type OpenCodeConfigDirOptions = {
  binary: OpenCodeBinaryType
  version?: string | null
  checkExisting?: boolean
}

export type OpenCodeConfigPaths = {
  configDir: string
  configJson: string
  configJsonc: string
  packageJson: string
  matrixxConfig: string
}

export const TAURI_APP_IDENTIFIER = "ai.opencode.desktop"
export const TAURI_APP_IDENTIFIER_DEV = "ai.opencode.desktop.dev"

const MAX_CONFIG_DIR_CACHE_ENTRIES = 256
const configDirCache = new Map<string, string>()

type FsProbeTracker = {
  usedFs: boolean
}

export function isDevBuild(version: string | null | undefined): boolean {
  if (!version) return false
  return version.includes("-dev") || version.includes(".dev")
}

function isCacheableBranch(
  options: OpenCodeConfigDirOptions,
  checkExisting: boolean,
): boolean {
  if (options.binary === "opencode") {
    return process.platform !== "win32" || Boolean(process.env.OPENCODE_CONFIG_DIR?.trim())
  }
  return !checkExisting
}

function buildConfigDirCacheKey(
  options: OpenCodeConfigDirOptions,
  checkExisting: boolean,
): string {
  return `${options.binary}\0${options.version ?? ""}\0${checkExisting ? "1" : "0"}\0${process.platform}\0${homedir()}\0${process.env.OPENCODE_CONFIG_DIR ?? ""}\0${process.env.XDG_CONFIG_HOME ?? ""}\0${process.env.APPDATA ?? ""}`
}

function rememberConfigDir(cacheKey: string, dir: string): void {
  configDirCache.set(cacheKey, dir)
  if (configDirCache.size > MAX_CONFIG_DIR_CACHE_ENTRIES) {
    const oldest = configDirCache.keys().next().value
    if (oldest !== undefined) configDirCache.delete(oldest)
  }
}

function getTauriConfigDir(identifier: string): string {
  const platform = process.platform

  switch (platform) {
    case "darwin":
      return join(homedir(), "Library", "Application Support", identifier)

    case "win32": {
      const appData = process.env.APPDATA || join(homedir(), "AppData", "Roaming")
      return join(appData, identifier)
    }
    default: {
      const xdgConfig = process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
      return join(xdgConfig, identifier)
    }
  }
}

function getCliConfigDir(probe: FsProbeTracker): string {
  const envConfigDir = process.env.OPENCODE_CONFIG_DIR?.trim()
  if (envConfigDir) {
    return resolve(envConfigDir)
  }

  if (process.platform === "win32") {
    probe.usedFs = true
    const crossPlatformDir = join(homedir(), ".config", "opencode")
    const crossPlatformConfig = join(crossPlatformDir, "opencode.json")

    if (existsSync(crossPlatformConfig)) {
      return crossPlatformDir
    }

    const appData = process.env.APPDATA || join(homedir(), "AppData", "Roaming")
    const appdataDir = join(appData, "opencode")
    const appdataConfig = join(appdataDir, "opencode.json")

    if (existsSync(appdataConfig)) {
      return appdataDir
    }

    return crossPlatformDir
  }

  const xdgConfig = process.env.XDG_CONFIG_HOME || join(homedir(), ".config")
  return join(xdgConfig, "opencode")
}

export function getOpenCodeConfigDir(options: OpenCodeConfigDirOptions): string {
  const { binary, version, checkExisting = true } = options
  const cacheKey = isCacheableBranch(options, checkExisting)
    ? buildConfigDirCacheKey(options, checkExisting)
    : undefined

  if (cacheKey !== undefined) {
    const cached = configDirCache.get(cacheKey)
    if (cached !== undefined) {
      // Bump insertion order so an active key is not the oldest evicted entry.
      configDirCache.delete(cacheKey)
      configDirCache.set(cacheKey, cached)
      return cached
    }
  }

  const probe: FsProbeTracker = { usedFs: false }
  let dir: string

  if (binary === "opencode") {
    dir = getCliConfigDir(probe)
  } else {
    const identifier = isDevBuild(version) ? TAURI_APP_IDENTIFIER_DEV : TAURI_APP_IDENTIFIER
    dir = getTauriConfigDir(identifier)

    if (checkExisting) {
      const legacyDir = getCliConfigDir(probe)
      const legacyConfig = join(legacyDir, "opencode.json")
      const legacyConfigC = join(legacyDir, "opencode.jsonc")
      probe.usedFs = true

      if (existsSync(legacyConfig) || existsSync(legacyConfigC)) {
        dir = legacyDir
      }
    }
  }

  if (cacheKey !== undefined && !probe.usedFs) {
    rememberConfigDir(cacheKey, dir)
  }

  return dir
}

export function getOpenCodeConfigPaths(options: OpenCodeConfigDirOptions): OpenCodeConfigPaths {
  const configDir = getOpenCodeConfigDir(options)

  return {
    configDir,
    configJson: join(configDir, "opencode.json"),
    configJsonc: join(configDir, "opencode.jsonc"),
    packageJson: join(configDir, "package.json"),
    matrixxConfig: join(configDir, "matrixx.json"),
  }
}

/** @internal */
export function _resetOpenCodeConfigDirCacheForTesting(): void {
  configDirCache.clear()
}

/** @internal */
export function _openCodeConfigDirCacheSizeForTesting(): number {
  return configDirCache.size
}
