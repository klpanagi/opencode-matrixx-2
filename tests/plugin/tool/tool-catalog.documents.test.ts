/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MatrixxConfig } from "../../../src/config"
import type { MatrixxContext } from "../../../src/plugin/tool/context"
import type { SkillContext } from "../../../src/plugin/tool/skill-context"
import { createToolCatalog } from "../../../src/plugin/tool/tool-catalog"

const TOOL_NAME = "document_to_markdown"

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "matrixx-documents-catalog-"))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function makeArgs(pluginConfig: MatrixxConfig) {
  return {
    ctx: { directory: root, worktree: root, client: {} } as unknown as MatrixxContext,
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

function isRegistered(pluginConfig: MatrixxConfig): boolean {
  const { filteredTools } = createToolCatalog(makeArgs(pluginConfig))
  return filteredTools[TOOL_NAME] !== undefined
}

describe("tool-catalog document_to_markdown registration", () => {
  test("registers the tool when tool_gating.documents is true", () => {
    //#given an explicit opt-in and an empty workspace
    const config = { tool_gating: { documents: true } } as unknown as MatrixxConfig

    //#when building the tool catalog
    const registered = isRegistered(config)

    //#then the tool is exposed so the backend gate can report its own error
    expect(registered).toBe(true)
  })

  test("auto-registers when a supported document exists and no uvx is needed", () => {
    //#given a workspace with a PDF and no override
    writeFileSync(join(root, "spec.pdf"), "not a real pdf")
    const config = { tool_gating: {} } as unknown as MatrixxConfig

    //#when building the tool catalog
    const registered = isRegistered(config)

    //#then the TypeScript backend makes the tool available without an external converter
    expect(registered).toBe(true)
  })

  test("keeps the tool hidden when tool_gating.documents is false even with a document present", () => {
    //#given a workspace with a document and an explicit opt-out
    writeFileSync(join(root, "spec.pdf"), "not a real pdf")
    const config = { tool_gating: { documents: false } } as unknown as MatrixxConfig

    //#when building the tool catalog
    const registered = isRegistered(config)

    //#then the tool stays unregistered
    expect(registered).toBe(false)
  })

  test("registers by default even without a supported document in the workspace", () => {
    //#given an empty workspace and no override
    const config = { tool_gating: {} } as unknown as MatrixxConfig

    //#when building the tool catalog
    const registered = isRegistered(config)

    //#then the tool is always exposed so out-of-workspace documents stay readable
    expect(registered).toBe(true)
  })

  test("honours disabled_tools over an explicit opt-in", () => {
    //#given an explicit opt-in plus a disabled_tools entry
    const config = {
      tool_gating: { documents: true },
      disabled_tools: [TOOL_NAME],
    } as unknown as MatrixxConfig

    //#when building the tool catalog
    const registered = isRegistered(config)

    //#then the explicit disable wins
    expect(registered).toBe(false)
  })

  test("does not register the retired MCP tool name", () => {
    //#given a fully permissive config
    const config = { tool_gating: { documents: true } } as unknown as MatrixxConfig

    //#when building the tool catalog
    const { filteredTools } = createToolCatalog(makeArgs(config))

    //#then no MCP-namespaced document tool exists
    expect(Object.keys(filteredTools).some((name) => name.startsWith("document_reader"))).toBe(false)
  })
})
