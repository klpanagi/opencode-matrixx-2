/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  getOpenCodeConfigPath,
  isLocalRepoCheckout,
  resolvePluginEntry,
  updatePluginEntries,
} from "../../../src/cli/install/plugin-entry"

let sandbox: string
let prevXdg: string | undefined
let prevHome: string | undefined
let prevOpencodeDir: string | undefined

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), "matrixx-plugin-entry-"))
  prevXdg = process.env.XDG_CONFIG_HOME
  prevHome = process.env.HOME
  prevOpencodeDir = process.env.OPENCODE_CONFIG_DIR
  process.env.XDG_CONFIG_HOME = join(sandbox, "xdg")
  process.env.HOME = join(sandbox, "home")
  delete process.env.OPENCODE_CONFIG_DIR
  mkdirSync(process.env.XDG_CONFIG_HOME, { recursive: true })
  mkdirSync(process.env.HOME, { recursive: true })
})

afterEach(() => {
  if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME
  else process.env.XDG_CONFIG_HOME = prevXdg
  if (prevHome === undefined) delete process.env.HOME
  else process.env.HOME = prevHome
  if (prevOpencodeDir === undefined) delete process.env.OPENCODE_CONFIG_DIR
  else process.env.OPENCODE_CONFIG_DIR = prevOpencodeDir
  rmSync(sandbox, { recursive: true, force: true })
})

function makeCheckout(dir: string, withDist: boolean): void {
  mkdirSync(join(dir, "src"), { recursive: true })
  writeFileSync(join(dir, "src", "index.ts"), "export default {}\n")
  writeFileSync(join(dir, "package.json"), '{ "name": "fixture" }\n')
  if (withDist) {
    mkdirSync(join(dir, "dist"), { recursive: true })
    writeFileSync(join(dir, "dist", "index.js"), "export default {}\n")
  }
}

describe("getOpenCodeConfigPath", () => {
  test("uses XDG_CONFIG_HOME instead of homedir", () => {
    //#given
    const expected = join(sandbox, "xdg", "opencode", "opencode.json")

    //#when
    const result = getOpenCodeConfigPath()

    //#then
    expect(result).toBe(expected)
    expect(result).not.toContain(join(sandbox, "home"))
  })

  test("prefers an existing opencode.jsonc", () => {
    //#given
    const cfgDir = join(sandbox, "xdg", "opencode")
    mkdirSync(cfgDir, { recursive: true })
    const jsoncPath = join(cfgDir, "opencode.jsonc")
    writeFileSync(jsoncPath, "{}\n")

    //#when
    const result = getOpenCodeConfigPath()

    //#then
    expect(result).toBe(jsoncPath)
  })
})

describe("isLocalRepoCheckout", () => {
  test("is true for a repo checkout with src/index.ts and package.json", () => {
    //#given
    const dir = join(sandbox, "checkout")
    makeCheckout(dir, false)

    //#when
    const result = isLocalRepoCheckout(dir)

    //#then
    expect(result).toBe(true)
  })

  test("is false for a plain directory", () => {
    //#given
    const dir = join(sandbox, "plain")
    mkdirSync(dir, { recursive: true })

    //#when
    const result = isLocalRepoCheckout(dir)

    //#then
    expect(result).toBe(false)
  })
})

describe("resolvePluginEntry", () => {
  test("returns npm package name for a non-checkout directory", () => {
    //#given
    const dir = join(sandbox, "plain")
    mkdirSync(dir, { recursive: true })

    //#when
    const result = resolvePluginEntry(dir, {})

    //#then
    expect(result).toBe("opencode-matrixx-v2")
  })

  test("returns dist entry for a local checkout with dist", () => {
    //#given
    const dir = join(sandbox, "checkout-dist")
    makeCheckout(dir, true)

    //#when
    const result = resolvePluginEntry(dir, {})

    //#then
    expect(result).toBe(`file://${join(dir, "dist", "index.js")}`)
  })

  test("returns checkout directory when dist is absent", () => {
    //#given
    const dir = join(sandbox, "checkout-src")
    makeCheckout(dir, false)

    //#when
    const result = resolvePluginEntry(dir, {})

    //#then
    expect(result).toBe(`file://${dir}`)
  })

  test("honours opts.local for a directory that is not detected as checkout", () => {
    //#given
    const dir = join(sandbox, "forced")
    mkdirSync(dir, { recursive: true })

    //#when
    const result = resolvePluginEntry(dir, { local: true })

    //#then
    expect(result).toBe(`file://${dir}`)
  })
})

describe("updatePluginEntries", () => {
  test("creates the config file and parent directory when missing", async () => {
    //#given
    const cfgPath = getOpenCodeConfigPath()
    const cwd = join(sandbox, "project")
    mkdirSync(cwd, { recursive: true })

    //#when
    const result = await updatePluginEntries({
      cwd,
      ensure: ["opencode-matrixx-v2"],
      dryRun: false,
      backup: true,
    })

    //#then
    expect(result.path).toBe(cfgPath)
    expect(existsSync(cfgPath)).toBe(true)
    expect(result.changed).toBe(true)
    expect(result.plugins).toEqual(["opencode-matrixx-v2"])
    expect(JSON.parse(readFileSync(cfgPath, "utf-8")).plugin).toEqual(["opencode-matrixx-v2"])
  })

  test("preserves an existing // keep-me comment", async () => {
    //#given
    const cfgPath = getOpenCodeConfigPath()
    mkdirSync(join(sandbox, "xdg", "opencode"), { recursive: true })
    writeFileSync(cfgPath, '{\n  // keep-me\n  "plugin": ["some-other-plugin"]\n}\n')

    //#when
    await updatePluginEntries({
      cwd: join(sandbox, "project"),
      ensure: ["opencode-matrixx-v2"],
      dryRun: false,
      backup: true,
    })

    //#then
    const text = readFileSync(cfgPath, "utf-8")
    expect(text).toContain("// keep-me")
    expect(text).toContain('"opencode-matrixx-v2"')
  })

  test("preserves existing order and appends only missing entries", async () => {
    //#given
    const cfgPath = getOpenCodeConfigPath()
    mkdirSync(join(sandbox, "xdg", "opencode"), { recursive: true })
    writeFileSync(cfgPath, '{ "plugin": ["a", "b"] }\n')

    //#when
    const result = await updatePluginEntries({
      cwd: join(sandbox, "project"),
      ensure: ["b", "c"],
      dryRun: false,
      backup: true,
    })

    //#then
    expect(result.plugins).toEqual(["a", "b", "c"])
  })

  test("filters removed entries before appending ensured ones", async () => {
    //#given
    const cfgPath = getOpenCodeConfigPath()
    mkdirSync(join(sandbox, "xdg", "opencode"), { recursive: true })
    writeFileSync(cfgPath, '{ "plugin": ["a", "b", "c"] }\n')

    //#when
    const result = await updatePluginEntries({
      cwd: join(sandbox, "project"),
      ensure: ["d"],
      remove: ["b"],
      dryRun: false,
      backup: true,
    })

    //#then
    expect(result.plugins).toEqual(["a", "c", "d"])
  })

  test("second identical call reports changed:false and adds no backup", async () => {
    //#given
    const cfgPath = getOpenCodeConfigPath()
    mkdirSync(join(sandbox, "xdg", "opencode"), { recursive: true })
    writeFileSync(cfgPath, '{ "plugin": ["some-other-plugin"] }\n')
    const opts = {
      cwd: join(sandbox, "project"),
      ensure: ["opencode-matrixx-v2"],
      dryRun: false,
      backup: true,
    }
    await updatePluginEntries(opts)
    const backupsAfterFirst = readdirSync(join(sandbox, "xdg", "opencode")).filter((f) => f.includes(".bak.")).length

    //#when
    const second = await updatePluginEntries(opts)

    //#then
    expect(second.changed).toBe(false)
    const backupsAfterSecond = readdirSync(join(sandbox, "xdg", "opencode")).filter((f) => f.includes(".bak.")).length
    expect(backupsAfterSecond).toBe(backupsAfterFirst)
  })

  test("writes a .bak.<ISO> backup only when the file changes", async () => {
    //#given
    const cfgPath = getOpenCodeConfigPath()
    mkdirSync(join(sandbox, "xdg", "opencode"), { recursive: true })
    const original = '{ "plugin": ["some-other-plugin"] }\n'
    writeFileSync(cfgPath, original)

    //#when
    await updatePluginEntries({
      cwd: join(sandbox, "project"),
      ensure: ["opencode-matrixx-v2"],
      dryRun: false,
      backup: true,
    })

    //#then
    const dir = join(sandbox, "xdg", "opencode")
    const backup = readdirSync(dir).find((f) => f.startsWith("opencode.json.bak."))
    expect(backup).toBeDefined()
    expect(readdirSync(dir).some((f) => f.includes(".tmp."))).toBe(false)
    expect(readFileSync(join(dir, backup as string), "utf-8")).toBe(original)
  })

  test("dryRun writes nothing and reports the computed plugins", async () => {
    //#given
    const cfgPath = getOpenCodeConfigPath()

    //#when
    const result = await updatePluginEntries({
      cwd: join(sandbox, "project"),
      ensure: ["opencode-matrixx-v2"],
      dryRun: true,
      backup: true,
    })

    //#then
    expect(result.plugins).toEqual(["opencode-matrixx-v2"])
    expect(result.changed).toBe(true)
    expect(existsSync(cfgPath)).toBe(false)
  })
})
