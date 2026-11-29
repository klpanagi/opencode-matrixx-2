/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { SecurityConfigSchema } from "../../../src/config/schema/security"
import { ToolGatingConfigSchema } from "../../../src/config/schema/tool-policy"

describe("ToolGatingConfigSchema.documents", () => {
  test("accepts documents=true", () => {
    //#given
    const input = { documents: true }

    //#when
    const parsed = ToolGatingConfigSchema.parse(input)

    //#then
    expect(parsed.documents).toBe(true)
  })

  test("accepts documents=false", () => {
    //#given
    const input = { documents: false }

    //#when
    const parsed = ToolGatingConfigSchema.parse(input)

    //#then
    expect(parsed.documents).toBe(false)
  })

  test("leaves documents undefined when omitted so auto-detection stays in charge", () => {
    //#given
    const input = {}

    //#when
    const parsed = ToolGatingConfigSchema.parse(input)

    //#then
    expect(parsed.documents).toBeUndefined()
  })

  test("rejects a non-boolean documents value", () => {
    //#given
    const input = { documents: "yes" }

    //#when / #then
    expect(() => ToolGatingConfigSchema.parse(input)).toThrow()
  })

  test("keeps the other gating keys intact alongside documents", () => {
    //#given
    const input = { documents: true, pdf_figures: false }

    //#when
    const parsed = ToolGatingConfigSchema.parse(input)

    //#then
    expect(parsed.documents).toBe(true)
    expect(parsed.pdf_figures).toBe(false)
    expect(parsed.preset_tools).toBe(false)
  })
})

describe("ToolGatingConfigSchema.documents_backend", () => {
  test("accepts each supported preference", () => {
    //#given / #when / #then
    for (const value of ["auto", "markitdown", "builtin"] as const) {
      expect(ToolGatingConfigSchema.parse({ documents_backend: value }).documents_backend).toBe(value)
    }
  })

  test("leaves documents_backend undefined when omitted so auto preference stays in charge", () => {
    //#given
    const input = {}
    //#when
    const parsed = ToolGatingConfigSchema.parse(input)
    //#then
    expect(parsed.documents_backend).toBeUndefined()
  })

  test("rejects an unknown backend preference", () => {
    //#given
    const input = { documents_backend: "python" }
    //#when / #then
    expect(() => ToolGatingConfigSchema.parse(input)).toThrow()
  })
})

describe("SecurityConfigSchema.document_reader (deprecated, parsed and ignored)", () => {
  test("still accepts the legacy block so existing configs keep parsing", () => {
    //#given
    const input = { document_reader: { enabled: true } }

    //#when
    const parsed = SecurityConfigSchema.parse(input)

    //#then
    expect(parsed.document_reader.enabled).toBe(true)
  })

  test("defaults document_reader.enabled to false", () => {
    //#given
    const input = {}

    //#when
    const parsed = SecurityConfigSchema.parse(input)

    //#then
    expect(parsed.document_reader.enabled).toBe(false)
  })
})
