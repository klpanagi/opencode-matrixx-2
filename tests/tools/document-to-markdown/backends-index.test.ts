import { describe, expect, test } from "bun:test"
import { resolveBackends } from "../../../src/tools/document-to-markdown/backends"
import { MarkitdownBackend } from "../../../src/tools/document-to-markdown/backends/markitdown"
import { TypescriptBackend } from "../../../src/tools/document-to-markdown/backends/typescript"

describe("resolveBackends priority", () => {
  test("prefers the MarkItDown backend first with the TypeScript backend as fallback", () => {
    //#given a default backend resolution with no overrides
    //#when
    const backends = resolveBackends()
    //#then
    expect(backends).toHaveLength(2)
    expect(backends[0]).toBeInstanceOf(MarkitdownBackend)
    expect(backends[1]).toBeInstanceOf(TypescriptBackend)
  })

  test("honors explicit candidate overrides", () => {
    //#given an explicit candidate list
    const override = [new TypescriptBackend()]
    //#when
    const backends = resolveBackends({ candidates: override })
    //#then
    expect(backends).toBe(override)
  })
})
