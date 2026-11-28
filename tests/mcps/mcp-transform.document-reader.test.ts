/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import {
  buildBuiltinMcpEntries,
  DOCUMENT_READER_DEPRECATION_NOTICE,
} from "../../src/mcps/mcp.transform"

describe("buildBuiltinMcpEntries — document_reader retirement", () => {
  test("legacy {enabled:true} registers no document_reader entry", () => {
    //#given the legacy opt-in flag is still set and uvx is present
    //#when
    const { entries } = buildBuiltinMcpEntries({
      uvxAvailable: true,
      documentReader: { enabled: true },
    })
    //#then the retired MCP is never registered
    expect(entries).not.toHaveProperty("document_reader")
    expect(Object.keys(entries)).toEqual(["context7"])
  })

  test("legacy {enabled:true} pushes the deprecation notice", () => {
    //#given / #when
    const { notices } = buildBuiltinMcpEntries({
      uvxAvailable: true,
      documentReader: { enabled: true },
    })
    //#then
    expect(notices).toContain(DOCUMENT_READER_DEPRECATION_NOTICE)
    expect(notices[0]).toContain("document_to_markdown")
    expect(notices[0]).toContain("security.document_reader")
  })

  test("documentReader omitted ⇒ no notice, no failure", () => {
    //#given no legacy flag at all
    //#when
    const { entries, failures, notices } = buildBuiltinMcpEntries({ uvxAvailable: true })
    //#then
    expect(entries).not.toHaveProperty("document_reader")
    expect(failures).toHaveLength(0)
    expect(notices).toHaveLength(0)
  })

  test("documentReader {enabled:false} ⇒ no notice", () => {
    //#given the flag is explicitly off
    //#when
    const { entries, notices } = buildBuiltinMcpEntries({
      uvxAvailable: true,
      documentReader: { enabled: false },
    })
    //#then
    expect(entries).not.toHaveProperty("document_reader")
    expect(notices).toHaveLength(0)
  })

  test("uvx missing never yields a document_reader failure", () => {
    //#given uvx is unavailable and the legacy flag is set
    //#when
    const { entries, failures } = buildBuiltinMcpEntries({
      uvxAvailable: false,
      documentReader: { enabled: true },
    })
    //#then
    expect(entries).not.toHaveProperty("document_reader")
    expect(failures).toHaveLength(0)
  })

  test("disabledMcps document_reader ⇒ no notice, no throw, no failure", () => {
    //#given the retired name in disabled_mcps is simply unknown now
    //#when
    const run = () =>
      buildBuiltinMcpEntries({
        uvxAvailable: true,
        disabledMcps: ["document_reader"],
        documentReader: { enabled: true },
      })

    //#then
    expect(run).not.toThrow()
    const { entries, failures, notices } = run()
    expect(entries).not.toHaveProperty("document_reader")
    expect(failures).toHaveLength(0)
    expect(notices).toHaveLength(0)
  })
})
