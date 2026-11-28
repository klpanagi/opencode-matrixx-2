/// <reference types="bun-types" />

import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import type { MatrixxConfig } from "../../../src/config"

import * as mcpModule from "../../../src/mcps"
import { getMcpStartupWarnings } from "../../../src/mcps/mcp-startup-state"
import * as shared from "../../../src/shared"

const realBuildBuiltinMcpEntries = mcpModule.buildBuiltinMcpEntries

type BuildInput = Parameters<typeof realBuildBuiltinMcpEntries>[0]

let buildBuiltinMcpEntriesSpy: ReturnType<typeof spyOn>
let logSpy: ReturnType<typeof spyOn>

beforeEach(() => {
  buildBuiltinMcpEntriesSpy = spyOn(mcpModule, "buildBuiltinMcpEntries").mockReturnValue({
    entries: {},
    failures: [],
    notices: [],
  })
  logSpy = spyOn(shared, "log").mockImplementation(() => {})
})

afterEach(() => {
  buildBuiltinMcpEntriesSpy.mockRestore()
  logSpy.mockRestore()
})

function createPluginConfig(overrides: Partial<MatrixxConfig> = {}): MatrixxConfig {
  return {
    disabled_mcps: [],
    ...overrides,
  } as MatrixxConfig
}

const EMPTY_PLUGIN_COMPONENTS = {
  commands: {},
  skills: {},
  agents: {},
  mcpServers: {},
  hooksConfigs: [],
  plugins: [],
  errors: [],
}

describe("applyMcpConfig", () => {
  test("preserves enabled:false from user config", async () => {
    //#given
    const userMcp = {
      firecrawl: { type: "remote", url: "https://firecrawl.example.com", enabled: false },
      exa: { type: "remote", url: "https://exa.example.com", enabled: true },
    }

    const config: Record<string, unknown> = { mcp: userMcp }
    const pluginConfig = createPluginConfig()

    //#when
    const { applyMcpConfig } = await import("../../../src/plugin/handlers/mcp-config-handler")
    await applyMcpConfig({ config, pluginConfig, pluginComponents: EMPTY_PLUGIN_COMPONENTS })

    //#then
    const mergedMcp = config.mcp as Record<string, Record<string, unknown>>
    expect(mergedMcp.firecrawl.enabled).toBe(false)
    expect(mergedMcp.exa.enabled).toBe(true)
  })

  test("applies disabled_mcps to MCPs from all sources", async () => {
    //#given
    buildBuiltinMcpEntriesSpy.mockReturnValue({
      entries: { context7: { type: "remote", url: "https://mcp.context7.com/mcp", enabled: true } },
      failures: [],
      notices: [],
    })

    const config: Record<string, unknown> = { mcp: {} }
    const pluginConfig = createPluginConfig({ disabled_mcps: ["playwright"] })

    //#when
    const { applyMcpConfig } = await import("../../../src/plugin/handlers/mcp-config-handler")
    await applyMcpConfig({
      config,
      pluginConfig,
      pluginComponents: {
        ...EMPTY_PLUGIN_COMPONENTS,
        mcpServers: {
          "plugin:custom": { type: "local", command: ["npx", "custom"], enabled: true },
        },
      },
    })

    //#then
    const mergedMcp = config.mcp as Record<string, Record<string, unknown>>
    expect(mergedMcp).not.toHaveProperty("playwright")
    expect(mergedMcp).toHaveProperty("context7")
    expect(mergedMcp).toHaveProperty("plugin:custom")
  })

  test("works when no user MCPs have enabled:false", async () => {
    //#given
    const userMcp = {
      exa: { type: "remote", url: "https://exa.example.com", enabled: true },
      firecrawl: { type: "remote", url: "https://firecrawl.example.com", enabled: true },
    }

    const config: Record<string, unknown> = { mcp: userMcp }
    const pluginConfig = createPluginConfig()

    //#when
    const { applyMcpConfig } = await import("../../../src/plugin/handlers/mcp-config-handler")
    await applyMcpConfig({ config, pluginConfig, pluginComponents: EMPTY_PLUGIN_COMPONENTS })

    //#then
    const mergedMcp = config.mcp as Record<string, Record<string, unknown>>
    expect(mergedMcp.exa.enabled).toBe(true)
    expect(mergedMcp.firecrawl.enabled).toBe(true)
  })

  test("deletes plugin MCPs that are in disabled_mcps", async () => {
    //#given
    const config: Record<string, unknown> = { mcp: {} }
    const pluginConfig = createPluginConfig({ disabled_mcps: ["plugin:custom"] })

    //#when
    const { applyMcpConfig } = await import("../../../src/plugin/handlers/mcp-config-handler")
    await applyMcpConfig({
      config,
      pluginConfig,
      pluginComponents: {
        ...EMPTY_PLUGIN_COMPONENTS,
        mcpServers: {
          "plugin:custom": { type: "local", command: ["npx", "custom"], enabled: true },
        },
      },
    })

    //#then
    const mergedMcp = config.mcp as Record<string, Record<string, unknown>>
    expect(mergedMcp).not.toHaveProperty("plugin:custom")
  })
  test("logs failures when buildBuiltinMcpEntries reports them", async () => {
    //#given
    buildBuiltinMcpEntriesSpy.mockReturnValue({
      entries: { context7: { type: "remote", url: "https://mcp.context7.com/mcp", enabled: true } },
      failures: [{ name: "document_reader", error: "uvx not found" }],
      notices: [],
    })

    const config: Record<string, unknown> = { mcp: {} }
    const pluginConfig = createPluginConfig()

    //#when
    const { applyMcpConfig } = await import("../../../src/plugin/handlers/mcp-config-handler")
    await applyMcpConfig({ config, pluginConfig, pluginComponents: EMPTY_PLUGIN_COMPONENTS })

    //#then
    expect(logSpy).toHaveBeenCalled()
    const logged = logSpy.mock.calls.map((c) => c[0]).join(" ")
    expect(logged).toContain("MCP")
    expect(logged).toContain("document_reader")
  })

  test("writes no config.mcp.document_reader even when the legacy flag is true", async () => {
    //#given the real builder runs with the legacy security flag set
    buildBuiltinMcpEntriesSpy.mockImplementation((input: BuildInput) => realBuildBuiltinMcpEntries(input))

    const config: Record<string, unknown> = { mcp: {} }
    const pluginConfig = createPluginConfig({
      security: { document_reader: { enabled: true } } as MatrixxConfig["security"],
    })

    //#when
    const { applyMcpConfig } = await import("../../../src/plugin/handlers/mcp-config-handler")
    await applyMcpConfig({ config, pluginConfig, pluginComponents: EMPTY_PLUGIN_COMPONENTS })

    //#then
    const mergedMcp = config.mcp as Record<string, unknown>
    expect(mergedMcp).not.toHaveProperty("document_reader")
    expect(mergedMcp).toHaveProperty("context7")
  })

  test("routes the document_reader deprecation notice to startup warnings", async () => {
    //#given the real builder runs with the legacy security flag set
    buildBuiltinMcpEntriesSpy.mockImplementation((input: BuildInput) => realBuildBuiltinMcpEntries(input))

    const config: Record<string, unknown> = { mcp: {} }
    const pluginConfig = createPluginConfig({
      security: { document_reader: { enabled: true } } as MatrixxConfig["security"],
    })

    //#when
    const { applyMcpConfig } = await import("../../../src/plugin/handlers/mcp-config-handler")
    await applyMcpConfig({ config, pluginConfig, pluginComponents: EMPTY_PLUGIN_COMPONENTS })

    //#then
    const warnings = getMcpStartupWarnings()
    expect(warnings.some((warning) => warning.includes("document_to_markdown"))).toBe(true)
  })
})
