/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test"
import {
  BUILTIN_MCP_TOOL_NAMES,
  CONTEXT7_QUERY_DOCS,
  CONTEXT7_RESOLVE_LIBRARY_ID,
  getBuiltinMcpToolNames,
} from "../../src/mcps/tool-names"

describe("builtin MCP tool names", () => {
  test("canonical names use a single underscore separator", () => {
    //#given the canonical builtin MCP tool names
    const names = [CONTEXT7_RESOLVE_LIBRARY_ID, CONTEXT7_QUERY_DOCS]

    //#when inspecting each name
    //#then each carries exactly one `__`-free server/tool separator
    for (const name of names) {
      expect(name).not.toContain("__")
    }
    expect(CONTEXT7_QUERY_DOCS).toBe("context7_query-docs")
    expect(CONTEXT7_RESOLVE_LIBRARY_ID).toBe("context7_resolve-library-id")
  })

  test("document_reader is no longer a builtin MCP", () => {
    //#given the builtin tool-name registry
    //#when inspecting its keys
    //#then only context7 remains
    expect(BUILTIN_MCP_TOOL_NAMES).not.toHaveProperty("document_reader")
    expect(Object.keys(BUILTIN_MCP_TOOL_NAMES)).toEqual(["context7"])
  })
})

describe("getBuiltinMcpToolNames", () => {
  test("lists context7 tools", () => {
    //#given no servers disabled
    //#when resolving builtin MCP tool names
    const names = getBuiltinMcpToolNames({ disabledMcps: [] })

    //#then only context7 tools are listed
    expect(names).toEqual([CONTEXT7_RESOLVE_LIBRARY_ID, CONTEXT7_QUERY_DOCS])
  })

  test("omits context7 tools when context7 is disabled", () => {
    //#given context7 disabled in config
    //#when resolving builtin MCP tool names
    const names = getBuiltinMcpToolNames({ disabledMcps: ["context7"] })

    //#then nothing is advertised
    expect(names).toEqual([])
  })

  test("never returns document_reader_convert_to_markdown", () => {
    //#given any disabled list, including the retired name
    const inputs = [
      {},
      { disabledMcps: [] },
      { disabledMcps: ["document_reader"] },
      { disabledMcps: ["context7", "document_reader"] },
    ]

    //#when / #then the retired tool is never advertised
    for (const input of inputs) {
      expect(getBuiltinMcpToolNames(input)).not.toContain("document_reader_convert_to_markdown")
    }
  })
})
