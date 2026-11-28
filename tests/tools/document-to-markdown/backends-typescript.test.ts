/// <reference types="bun-types" />
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { TypescriptBackend } from "../../../src/tools/document-to-markdown/backends/typescript"
import {
  CONVERT_TIMEOUT_MS,
  MAX_STDOUT_BYTES,
} from "../../../src/tools/document-to-markdown/constants"
import { DocumentToolError } from "../../../src/tools/document-to-markdown/types"
import { buildPdf, buildPdfMultiPage } from "./fixtures/pdf"
import { buildZip } from "./fixtures/zip"

const backend = new TypescriptBackend()
const encoder = new TextEncoder()

let sandbox: string

beforeAll(() => {
  sandbox = mkdtempSync(join(tmpdir(), "matrixx-doc-ts-backend-"))
})

afterAll(() => {
  rmSync(sandbox, { recursive: true, force: true })
})

function writeFixture(name: string, data: Uint8Array | string): string {
  const path = join(sandbox, name)
  writeFileSync(path, data)
  return path
}

function options(overrides: { maxBytes?: number; pages?: string } = {}) {
  return {
    timeoutMs: CONVERT_TIMEOUT_MS,
    maxBytes: overrides.maxBytes ?? MAX_STDOUT_BYTES,
    pages: overrides.pages,
  }
}

async function capture(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run()
  } catch (error) {
    return error
  }
  return undefined
}

describe("TypescriptBackend availability and extensions", () => {
  test("is always available and covers modern office formats", () => {
    //#given the built-in backend
    //#when / #then
    expect(backend.isAvailable()).toBe(true)
    expect(backend.name).toBe("typescript")
    for (const extension of [".pdf", ".docx", ".pptx", ".xlsx", ".html", ".md", ".csv"]) {
      expect(backend.supportedExtensions).toContain(extension)
    }
  })

  test("leaves EPUB to the optional MarkItDown backend", () => {
    //#given the backend that needs no external tool
    //#when / #then
    expect(backend.supportedExtensions).not.toContain(".epub")
  })
})

describe("TypescriptBackend PDF conversion", () => {
  test("extracts text from a single-page PDF", async () => {
    //#given a valid one-page PDF fixture
    const path = writeFixture("single.pdf", buildPdf("Hello from the TypeScript backend"))

    //#when
    const text = await backend.convert(path, options())

    //#then
    expect(text).toContain("Hello from the TypeScript backend")
  })

  test("selects only the requested page and labels it", async () => {
    //#given a two-page PDF and pages=2
    const path = writeFixture("multi.pdf", buildPdfMultiPage(["Page one text", "Page two text"]))

    //#when
    const text = await backend.convert(path, options({ pages: "2" }))

    //#then
    expect(text).toContain("## Page 2")
    expect(text).toContain("Page two text")
    expect(text).not.toContain("Page one text")
  })

  test("labels every page when the document has several and no selection is given", async () => {
    //#given a two-page PDF without pages
    const path = writeFixture("all-pages.pdf", buildPdfMultiPage(["Alpha page", "Beta page"]))

    //#when
    const text = await backend.convert(path, options())

    //#then
    expect(text).toContain("## Page 1")
    expect(text).toContain("## Page 2")
    expect(text).toContain("Alpha page")
    expect(text).toContain("Beta page")
  })

  test("rejects an invalid page selection with the accepted format", async () => {
    //#given a valid PDF and an unparseable pages value
    const path = writeFixture("bad-pages.pdf", buildPdfMultiPage(["One", "Two"]))

    //#when
    const caught = await capture(() => backend.convert(path, options({ pages: "abc" })))

    //#then
    expect(caught).toBeInstanceOf(DocumentToolError)
    const error = caught as DocumentToolError
    expect(error.code).toBe("E_CONVERT")
    expect(error.message).toContain("1-5,9")
  })
})

describe("TypescriptBackend OOXML and HTML conversion", () => {
  test("dispatches DOCX packages through the OOXML extractor", async () => {
    //#given a minimal docx package
    const buffer = buildZip([
      {
        name: "word/document.xml",
        data: encoder.encode("<w:document><w:body><w:p><w:r><w:t>Word body</w:t></w:r></w:p></w:body></w:document>"),
      },
    ])
    const path = writeFixture("sample.docx", buffer)

    //#when
    const text = await backend.convert(path, options())

    //#then
    expect(text).toBe("Word body\n")
  })

  test("converts HTML with scripts stripped", async () => {
    //#given an html file with inline script noise
    const path = writeFixture(
      "page.html",
      "<html><body><script>bad()</script><p>Good text</p></body></html>",
    )

    //#when
    const text = await backend.convert(path, options())

    //#then
    expect(text).toContain("Good text")
    expect(text).not.toContain("bad()")
  })
})

describe("TypescriptBackend text passthrough and limits", () => {
  test("returns text formats unchanged", async () => {
    //#given plain-text-family fixtures
    const fixtures: Array<[string, string]> = [
      ["notes.txt", "first line\nsecond line\n"],
      ["notes.md", "# Heading\n\nbody\n"],
      ["data.csv", "a,b\n1,2\n"],
      ["data.json", '{"a":1}\n'],
      ["data.yaml", "a: 1\n"],
    ]

    //#when / #then
    for (const [name, content] of fixtures) {
      const path = writeFixture(name, content)
      expect(await backend.convert(path, options())).toBe(content)
    }
  })

  test("throws E_TOO_LARGE when converted output exceeds maxBytes", async () => {
    //#given a text file larger than the injected output cap
    const path = writeFixture("big.txt", "x".repeat(100))

    //#when
    const caught = await capture(() => backend.convert(path, options({ maxBytes: 10 })))

    //#then
    expect(caught).toBeInstanceOf(DocumentToolError)
    expect((caught as DocumentToolError).code).toBe("E_TOO_LARGE")
  })

  test("rejects an extension it does not support", async () => {
    //#given an epub path
    const path = writeFixture("book.epub", "epub placeholder")

    //#when
    const caught = await capture(() => backend.convert(path, options()))

    //#then
    expect(caught).toBeInstanceOf(DocumentToolError)
    expect((caught as DocumentToolError).code).toBe("E_CONVERT")
  })
})
