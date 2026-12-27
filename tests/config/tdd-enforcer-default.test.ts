/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { MatrixxConfig } from "../../src/config"
import { isTddEnforcerEnabled, resolveTddEnforcerConfig } from "../../src/config/schema"
import { createSkillContext } from "../../src/plugin/tool/skill-context"

const REPO_ROOT = join(import.meta.dir, "..", "..")

describe("resolveTddEnforcerConfig default-true (issue #127)", () => {
  test("undefined resolves enabled:true", () => {
    //#given / #when
    const result = resolveTddEnforcerConfig(undefined)

    //#then
    expect(result).toEqual({ enabled: true })
  })

  test("empty object resolves enabled:true", () => {
    //#given / #when
    const result = resolveTddEnforcerConfig({})

    //#then
    expect(result.enabled).toBe(true)
  })

  test("explicit enabled:false is preserved (opt-out)", () => {
    //#given / #when
    const result = resolveTddEnforcerConfig({ enabled: false })

    //#then
    expect(result.enabled).toBe(false)
  })

  test("explicit enabled:true is preserved", () => {
    //#given / #when
    const result = resolveTddEnforcerConfig({ enabled: true })

    //#then
    expect(result.enabled).toBe(true)
  })

  test("undefined enabled key resolves enabled:true", () => {
    //#given / #when
    const result = resolveTddEnforcerConfig({ enabled: undefined })

    //#then
    expect(result.enabled).toBe(true)
  })

  test("isTddEnforcerEnabled mirrors the resolver", () => {
    //#given / #when / #then
    expect(isTddEnforcerEnabled(undefined)).toBe(true)
    expect(isTddEnforcerEnabled({})).toBe(true)
    expect(isTddEnforcerEnabled({ enabled: true })).toBe(true)
    expect(isTddEnforcerEnabled({ enabled: false })).toBe(false)
  })
})

describe("absent tdd_enforcer does not disable the skill", () => {
  test("createSkillContext keeps tdd-enforcer enabled when config block is absent", async () => {
    //#given a plugin config without tdd_enforcer
    const pluginConfig = {} as MatrixxConfig

    //#when the skill context is built
    const context = await createSkillContext({ directory: REPO_ROOT, pluginConfig })

    //#then tdd-enforcer is not in disabledSkills and stays available
    expect(context.disabledSkills.has("tdd-enforcer")).toBe(false)
    expect(context.availableSkills.some((skill) => skill.name === "tdd-enforcer")).toBe(true)
  })

  test("createSkillContext disables tdd-enforcer only on explicit enabled:false", async () => {
    //#given
    const pluginConfig = { tdd_enforcer: { enabled: false } } as MatrixxConfig

    //#when
    const context = await createSkillContext({ directory: REPO_ROOT, pluginConfig })

    //#then
    expect(context.disabledSkills.has("tdd-enforcer")).toBe(true)
  })

  test("agent-config-handler uses the shared resolver instead of raw optional read", () => {
    //#given the agent config handler source
    const source = readFileSync(
      join(REPO_ROOT, "src/plugin/handlers/agent-config-handler.ts"),
      "utf8",
    )

    //#when / #then
    expect(source).toContain("isTddEnforcerEnabled(params.pluginConfig.tdd_enforcer)")
    expect(source).not.toContain("params.pluginConfig.tdd_enforcer?.enabled")
  })

  test("skill-context uses the shared resolver instead of raw optional read", () => {
    //#given the skill context source
    const source = readFileSync(join(REPO_ROOT, "src/plugin/tool/skill-context.ts"), "utf8")

    //#when / #then
    expect(source).toContain("isTddEnforcerEnabled(pluginConfig.tdd_enforcer)")
    expect(source).not.toContain("pluginConfig.tdd_enforcer?.enabled")
  })
})
