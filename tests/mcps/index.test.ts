import { describe, expect, test } from "bun:test"
import { createBuiltinMcps } from "../../src/mcps/index"

// NOTE: after the document_reader retirement only context7 remains a builtin MCP.
// security.document_reader is kept for config compatibility and only drives a notice.

const LEGACY_DOCUMENT_READER_CONFIG = {
  security: { document_reader: { enabled: true } },
} as unknown as Parameters<typeof createBuiltinMcps>[1]

describe("createBuiltinMcps — { mcps, failures } contract", () => {
  test("returns { mcps, failures, notices } with only context7", () => {
    //#given the legacy document_reader flag is still set
    //#when
    const result = createBuiltinMcps([], LEGACY_DOCUMENT_READER_CONFIG, {
      isCommandAvailable: () => true,
    })

    //#then
    expect(result).toHaveProperty("mcps")
    expect(result).toHaveProperty("failures")
    expect(result).toHaveProperty("notices")
    expect(result.mcps).toHaveProperty("context7")
    expect(result.mcps).not.toHaveProperty("document_reader")
    expect(result.mcps).not.toHaveProperty("websearch")
    expect(Object.keys(result.mcps)).toHaveLength(1)
    expect(result.failures).toHaveLength(0)
  })

  test("legacy security.document_reader flag only produces a deprecation notice", () => {
    //#given / #when
    const result = createBuiltinMcps([], LEGACY_DOCUMENT_READER_CONFIG, {
      isCommandAvailable: () => true,
    })

    //#then
    expect(result.mcps).not.toHaveProperty("document_reader")
    expect(result.notices).toHaveLength(1)
    expect(result.notices[0]).toContain("document_to_markdown")
    expect(result.notices[0]).toContain("security.document_reader")
  })

  test("no notice when the legacy flag is absent", () => {
    //#given no security config
    //#when
    const result = createBuiltinMcps([], undefined, { isCommandAvailable: () => true })

    //#then
    expect(result.mcps).toHaveProperty("context7")
    expect(result.notices).toHaveLength(0)
    expect(result.failures).toHaveLength(0)
  })

  test("accepts document_reader in disabled_mcps as an unknown name", () => {
    //#given the retired MCP name listed as disabled
    //#when
    const result = createBuiltinMcps(["document_reader"], LEGACY_DOCUMENT_READER_CONFIG, {
      isCommandAvailable: () => true,
    })

    //#then no entry, no failure, no notice from the unknown name
    expect(result.mcps).toHaveProperty("context7")
    expect(result.mcps).not.toHaveProperty("document_reader")
    expect(result.failures).toHaveLength(0)
    expect(result.notices).toHaveLength(0)
  })

  test("filters out disabled built-in MCPs", () => {
    //#given
    const disabledMcps = ["context7"]

    //#when
    const result = createBuiltinMcps(disabledMcps, undefined, { isCommandAvailable: () => true })

    //#then
    expect(result.mcps).not.toHaveProperty("websearch")
    expect(result.mcps).not.toHaveProperty("context7")
    expect(Object.keys(result.mcps)).toHaveLength(0)
    expect(result.failures).toHaveLength(0)
  })

  test("ignores unknown MCP names in disabled_mcps", () => {
    //#given
    const disabledMcps = ["playwright", "custom", "websearch", "document_reader"]

    //#when
    const result = createBuiltinMcps(disabledMcps, undefined, { isCommandAvailable: () => true })

    //#then
    expect(result.mcps).not.toHaveProperty("websearch")
    expect(result.mcps).toHaveProperty("context7")
    expect(Object.keys(result.mcps)).toHaveLength(1)
  })
})

describe("createBuiltinMcps — defensive creation", () => {
  test("uvx missing never produces a document_reader entry or failure", () => {
    //#given
    const result = createBuiltinMcps([], LEGACY_DOCUMENT_READER_CONFIG, {
      isCommandAvailable: (cmd) => cmd !== "uvx",
    })

    //#then
    expect(result.mcps).not.toHaveProperty("document_reader")
    expect(result.failures).toHaveLength(0)
    expect(result.mcps).toHaveProperty("context7")
    expect(result.mcps).not.toHaveProperty("websearch")
  })
})
