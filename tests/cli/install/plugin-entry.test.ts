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
  test("uses XDG_CONFIG_HOME and prefers .jsonc on a fresh machine", () => {
    //#given
    const expected = join(sandbox, "xdg", "opencode", "opencode.jsonc")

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

  test("returns the package name for a repo-like cwd unless local mode is requested", () => {
    //#given
    const dir = join(sandbox, "checkout-dist")
    makeCheckout(dir, true)

    //#when no local flag is passed
    const result = resolvePluginEntry(dir, {})

    //#then cwd contents never decide the entry
    expect(result).toBe("opencode-matrixx-v2")
  })

  test("returns dist entry when local mode is requested and dist exists", () => {
    //#given
    const dir = join(sandbox, "checkout-dist")
    makeCheckout(dir, true)

    //#when
    const result = resolvePluginEntry(dir, { local: true })

    //#then
    expect(result).toBe(`file://${join(dir, "dist", "index.js")}`)
  })

  test("returns checkout directory when local mode is requested but dist is absent", () => {
    //#given
    const dir = join(sandbox, "checkout-src")
    makeCheckout(dir, false)

    //#when
    const result = resolvePluginEntry(dir, { local: true })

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
    const backup = readdirSync(dir).find((f) => f.startsWith("opencode.jsonc.bak."))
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


describe("updatePluginEntries backup permissions", () => {
  test("the opencode config backup is readable only by the owner", async () => {
    //#given an existing opencode config with default permissions
    const { statSync } = await import("node:fs")
    const cfgPath = getOpenCodeConfigPath()
    mkdirSync(join(sandbox, "xdg", "opencode"), { recursive: true })
    writeFileSync(cfgPath, '{ "plugin": ["some-other-plugin"] }\n')

    //#when a change forces a backup
    await updatePluginEntries({
      cwd: join(sandbox, "project"),
      ensure: ["opencode-matrixx-v2"],
      dryRun: false,
      backup: true,
    })

    //#then the backup is mode 0600
    const dir = join(sandbox, "xdg", "opencode")
    const backup = readdirSync(dir).find((f) => f.startsWith("opencode.jsonc.bak."))
    expect(backup).toBeDefined()
    expect(statSync(join(dir, backup as string)).mode & 0o777).toBe(0o600)
  })
})

describe("updatePluginEntries normalization", () => {
  test("drops stale file:// and legacy matrixx entries before appending the ensured entry", async () => {
    //#given a plugin list with a stale local matrixx path, a v1 id, and an unrelated plugin
    const cfgPath = getOpenCodeConfigPath()
    mkdirSync(join(sandbox, "xdg", "opencode"), { recursive: true })
    writeFileSync(
      cfgPath,
      JSON.stringify({ plugin: ["file:///old/dist/index.js", "opencode-matrixx", "some-other-plugin"] }),
    )

    //#when ensuring the npm package
    const result = await updatePluginEntries({
      cwd: join(sandbox, "project"),
      ensure: ["opencode-matrixx-v2"],
      dryRun: false,
      backup: true,
    })

    //#then survivors keep their order and exactly one current entry is appended
    expect(result.plugins).toEqual(["some-other-plugin", "opencode-matrixx-v2"])
    expect(result.changed).toBe(true)

    //#and a second identical call is a no-op
    const second = await updatePluginEntries({
      cwd: join(sandbox, "project"),
      ensure: ["opencode-matrixx-v2"],
      dryRun: false,
      backup: true,
    })
    expect(second.changed).toBe(false)
    expect(second.plugins).toEqual(["some-other-plugin", "opencode-matrixx-v2"])
  })

  test("keeps an unrelated file:// plugin whose target exists", async () => {
    //#given an existing local plugin entry that is not Matrixx
    const cfgPath = getOpenCodeConfigPath()
    mkdirSync(join(sandbox, "xdg", "opencode"), { recursive: true })
    const otherEntry = `file://${import.meta.path}`
    writeFileSync(cfgPath, JSON.stringify({ plugin: [otherEntry] }))

    //#when ensuring the npm package
    const result = await updatePluginEntries({
      cwd: join(sandbox, "project"),
      ensure: ["opencode-matrixx-v2"],
      dryRun: false,
      backup: true,
    })

    //#then the unrelated local plugin is preserved
    expect(result.plugins).toEqual([otherEntry, "opencode-matrixx-v2"])
  })

  test("keeps an unrelated file:// plugin even when its path contains a matrixx-like directory name", async () => {
    //#given an existing local plugin whose directory name merely contains "matrixx"
    const cfgPath = getOpenCodeConfigPath()
    mkdirSync(join(sandbox, "xdg", "opencode"), { recursive: true })
    const otherDir = join(sandbox, "opencode-matrixx-2", "plugins")
    mkdirSync(otherDir, { recursive: true })
    const otherFile = join(otherDir, "some-plugin.ts")
    writeFileSync(otherFile, "export const plugin = () => ({})\n")
    const otherEntry = `file://${otherFile}`
    writeFileSync(cfgPath, JSON.stringify({ plugin: [otherEntry] }))

    //#when ensuring the npm package
    const result = await updatePluginEntries({
      cwd: join(sandbox, "project"),
      ensure: ["opencode-matrixx-v2"],
      dryRun: false,
      backup: true,
    })

    //#then the unrelated local plugin survives regardless of directory names
    expect(result.plugins).toEqual([otherEntry, "opencode-matrixx-v2"])
  })

  test("replaces a legacy @klpanagi scoped v1 id", async () => {
    //#given a scoped v1 id in the list
    const cfgPath = getOpenCodeConfigPath()
    mkdirSync(join(sandbox, "xdg", "opencode"), { recursive: true })
    writeFileSync(cfgPath, JSON.stringify({ plugin: ["@klpanagi/opencode-matrixx@1.2.3"] }))

    //#when ensuring the npm package
    const result = await updatePluginEntries({
      cwd: join(sandbox, "project"),
      ensure: ["opencode-matrixx-v2"],
      dryRun: false,
      backup: true,
    })

    //#then only the current entry remains
    expect(result.plugins).toEqual(["opencode-matrixx-v2"])
  })
})
