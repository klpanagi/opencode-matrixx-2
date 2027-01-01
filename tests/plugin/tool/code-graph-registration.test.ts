/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { MatrixxConfig } from "../../../src/config"
import type { MatrixxContext } from "../../../src/plugin/tool/context"
import type { SkillContext } from "../../../src/plugin/tool/skill-context"
import { createToolCatalog } from "../../../src/plugin/tool/tool-catalog"
import type { MatrixxToolContext } from "../../../src/shared/tool/define-tool"
import { shouldEnableCodeGraph } from "../../../src/plugin/tool/tool-policy"

const TOOL_NAME = "code_graph"

function makeArgs(pluginConfig: MatrixxConfig, directory = "/tmp/matrixx-code-graph-catalog") {
  return {
    ctx: { directory, worktree: directory, client: {} } as unknown as MatrixxContext,
    pluginConfig,
    skillContext: {
      builtinSkills: [],
      availableSkills: [],
      browserProvider: "playwright",
      disabledSkills: new Set<string>(),
    } as unknown as SkillContext,
    availableCategories: [],
  }
}

function registeredTools(pluginConfig: MatrixxConfig): string[] {
  const { filteredTools } = createToolCatalog(makeArgs(pluginConfig))
  return Object.keys(filteredTools)
}

describe("tool-catalog code_graph registration", () => {
  test("does not register code_graph when the config key is absent", () => {
    //#given
    const config = {} as unknown as MatrixxConfig

    //#when
    const tools = registeredTools(config)

    //#then
    expect(tools).not.toContain(TOOL_NAME)
  })

  test("does not register code_graph when enabled is false", () => {
    //#given
    const config = { code_graph: { enabled: false } } as unknown as MatrixxConfig

    //#when
    const tools = registeredTools(config)

    //#then
    expect(tools).not.toContain(TOOL_NAME)
  })

  test("does not register code_graph when enabled is undefined", () => {
    //#given
    const config = { code_graph: {} } as unknown as MatrixxConfig

    //#when
    const tools = registeredTools(config)

    //#then
    expect(tools).not.toContain(TOOL_NAME)
  })

  test("registers code_graph when enabled is true", () => {
    //#given
    const config = { code_graph: { enabled: true } } as unknown as MatrixxConfig

    //#when
    const tools = registeredTools(config)

    //#then
    expect(tools).toContain(TOOL_NAME)
  })

  test("disabled_tools still wins over an explicit opt-in", () => {
    //#given
    const config = {
      code_graph: { enabled: true },
      disabled_tools: [TOOL_NAME],
    } as unknown as MatrixxConfig

    //#when
    const tools = registeredTools(config)

    //#then
    expect(tools).not.toContain(TOOL_NAME)
  })

  test("the registered tool wires the resolved code_graph config", async () => {
    //#given
    const root = mkdtempSync(join("/tmp/opencode", "code-graph-catalog-"))
    try {
      mkdirSync(join(root, "src"), { recursive: true })
      writeFileSync(join(root, "src/a.ts"), "export const a = 1\n")
      writeFileSync(join(root, "src/b.py"), "def helper():\n    pass\n")
      writeFileSync(join(root, "src/c.py"), "def other():\n    pass\n")
      const config = {
        code_graph: {
          enabled: true,
          output: ".matrixx/custom-graph.json",
          max_files: 1,
          languages: ["python"],
        },
      } as unknown as MatrixxConfig

      //#when
      const { filteredTools } = createToolCatalog(makeArgs(config, root))
      const tool = filteredTools[TOOL_NAME]
      if (!tool) throw new Error("expected code_graph tool to be registered")
      const output = await tool.execute(
        { action: "index" },
        { directory: root } as unknown as MatrixxToolContext,
      )
      const result = JSON.parse(String(output)) as {
        ok: boolean
        filesIndexed: number
        truncated: boolean
        graphPath?: string
        languages: string[]
      }

      //#then
      expect(result.ok).toBe(true)
      expect(result.filesIndexed).toBe(1)
      expect(result.truncated).toBe(true)
      expect(result.languages).toEqual(["python"])
      expect(result.graphPath).toBe(join(realpathSync(root), ".matrixx/custom-graph.json"))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe("shouldEnableCodeGraph predicate", () => {
  test("is true only for the literal true", () => {
    //#given
    const values = [true, false, undefined, 1, "true"] as const

    //#when
    const results = values.map((v) => shouldEnableCodeGraph(v as unknown as boolean | undefined))

    //#then
    expect(results).toEqual([true, false, false, false, false])
  })
})
