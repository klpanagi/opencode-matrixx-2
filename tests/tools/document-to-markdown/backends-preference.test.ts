import { describe, expect, test } from "bun:test"
import { resolveBackendsForPreference } from "../../../src/tools/document-to-markdown/backends"
import { MarkitdownBackend } from "../../../src/tools/document-to-markdown/backends/markitdown"
import { TypescriptBackend } from "../../../src/tools/document-to-markdown/backends/typescript"

describe("resolveBackendsForPreference", () => {
  test("defaults to MarkItDown-first with the TypeScript backend as fallback", () => {
    //#given no preference
    //#when
    const backends = resolveBackendsForPreference()
    //#then
    expect(backends).toHaveLength(2)
    expect(backends[0]).toBeInstanceOf(MarkitdownBackend)
    expect(backends[1]).toBeInstanceOf(TypescriptBackend)
  })

  test("'auto' matches the default ordering", () => {
    //#given an explicit auto preference
    //#when
    const backends = resolveBackendsForPreference("auto")
    //#then
    expect(backends[0]).toBeInstanceOf(MarkitdownBackend)
    expect(backends[1]).toBeInstanceOf(TypescriptBackend)
  })

  test("'builtin' uses only the in-process TypeScript backend", () => {
    //#given a builtin preference
    //#when
    const backends = resolveBackendsForPreference("builtin")
    //#then
    expect(backends).toHaveLength(1)
    expect(backends[0]).toBeInstanceOf(TypescriptBackend)
  })

  test("'markitdown' uses only the MarkItDown backend", () => {
    //#given a markitdown preference
    //#when
    const backends = resolveBackendsForPreference("markitdown")
    //#then
    expect(backends).toHaveLength(1)
    expect(backends[0]).toBeInstanceOf(MarkitdownBackend)
  })
})
