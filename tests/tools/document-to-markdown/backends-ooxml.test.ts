/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { htmlToText } from "../../../src/tools/document-to-markdown/backends/html"
import {
  docxToText,
  pptxToText,
  xlsxToText,
} from "../../../src/tools/document-to-markdown/backends/ooxml"
import { DocumentToolError } from "../../../src/tools/document-to-markdown/types"
import { buildZip } from "./fixtures/zip"

const encoder = new TextEncoder()

function zipOf(files: Record<string, string>): Uint8Array {
  return buildZip(Object.entries(files).map(([name, content]) => ({ name, data: encoder.encode(content) })))
}

function capture(run: () => unknown): unknown {
  try {
    run()
  } catch (error) {
    return error
  }
  return undefined
}

describe("docxToText", () => {
  test("joins paragraphs, a tab and a line break while decoding entities", () => {
    //#given a document with two paragraphs, a tab and an escaped ampersand
    const buffer = zipOf({
      "word/document.xml": [
        "<w:document><w:body>",
        "<w:p><w:r><w:t>Hello</w:t></w:r></w:p>",
        "<w:p><w:r><w:t>Second</w:t><w:tab/><w:t>part &amp; more</w:t><w:br/><w:t>tail</w:t></w:r></w:p>",
        "</w:body></w:document>",
      ].join(""),
    })

    //#when
    const text = docxToText(buffer)

    //#then
    expect(text).toBe("Hello\nSecond\tpart & more\ntail\n")
  })

  test("returns an empty string when the document part is missing", () => {
    //#given a readable zip without word/document.xml
    const buffer = zipOf({ "word/styles.xml": "<w:styles/>" })

    //#when
    const text = docxToText(buffer)

    //#then
    expect(text).toBe("")
  })

  test("throws E_CONVERT for an unreadable archive", () => {
    //#given arbitrary bytes in place of a docx package
    const buffer = encoder.encode("not a docx")

    //#when
    const caught = capture(() => docxToText(buffer))

    //#then
    expect(caught).toBeInstanceOf(DocumentToolError)
    expect((caught as DocumentToolError).code).toBe("E_CONVERT")
  })
})

describe("pptxToText", () => {
  test("orders slides numerically and lists paragraph text", () => {
    //#given eleven slides whose names sort lexicographically out of order
    const files: Record<string, string> = {}
    for (const number of [10, 2, 1]) {
      files[`ppt/slides/slide${number}.xml`] = [
        "<p:sld><p:cSld><p:spTree><p:sp><p:txBody>",
        `<a:p><a:r><a:t>Slide ${number} title</a:t></a:r></a:p>`,
        `<a:p><a:r><a:t>Slide ${number} body</a:t></a:r></a:p>`,
        "</p:txBody></p:sp></p:spTree></p:cSld></p:sld>",
      ].join("")
    }

    //#when
    const text = pptxToText(zipOf(files))

    //#then
    expect(text.indexOf("## Slide 1")).toBeLessThan(text.indexOf("## Slide 2"))
    expect(text.indexOf("## Slide 2")).toBeLessThan(text.indexOf("## Slide 10"))
    expect(text).toContain("## Slide 10\nSlide 10 title\nSlide 10 body")
  })

  test("returns an empty string when no slide parts exist", () => {
    //#given a zip without slide XML
    const buffer = zipOf({ "ppt/presentation.xml": "<p:presentation/>" })

    //#when / #then
    expect(pptxToText(buffer)).toBe("")
  })
})

describe("xlsxToText", () => {
  test("resolves shared strings, inline strings and numeric cells", () => {
    //#given two sheets sharing a string table
    const buffer = zipOf({
      "xl/sharedStrings.xml": "<sst><si><t>Name</t></si><si><t>Alice</t></si></sst>",
      "xl/worksheets/sheet2.xml": [
        "<worksheet><sheetData>",
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>100</v></c></row>',
        "</sheetData></worksheet>",
      ].join(""),
      "xl/worksheets/sheet1.xml": [
        "<worksheet><sheetData>",
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>',
        '<row r="2"><c r="A2" t="inlineStr"><is><t>Bob</t></is></c><c r="B2"><v>42</v></c></row>',
        "</sheetData></worksheet>",
      ].join(""),
    })

    //#when
    const text = xlsxToText(buffer)

    //#then
    expect(text).toBe("## Sheet 1\nName\tAlice\nBob\t42\n\n## Sheet 2\nName\t100\n")
  })
})

describe("htmlToText", () => {
  test("removes script and style blocks, keeps structure and decodes entities", () => {
    //#given html with noisy head content and a one-row table
    const html = [
      "<html><head><style>.x{color:red}</style><script>alert('hi')</script></head>",
      "<body><h1>Title &amp; more</h1>",
      "<p>One<br>Two</p>",
      "<table><tr><td>A</td><td>B</td></tr></table>",
      "</body></html>",
    ].join("")

    //#when
    const text = htmlToText(html)

    //#then
    expect(text).toContain("Title & more")
    expect(text).toContain("One\nTwo")
    expect(text).toContain("A\tB")
    expect(text).not.toContain("alert")
    expect(text).not.toContain("color:red")
  })

  test("decodes numeric and hexadecimal entities", () => {
    //#given entities in decimal and hexadecimal form
    const html = "<p>&#65;&#x42;&quot;</p>"

    //#when / #then
    expect(htmlToText(html)).toBe('AB"\n')
  })

  test("collapses three or more blank lines to two", () => {
    //#given html with five consecutive paragraph breaks
    const html = "<p>a</p><p></p><p></p><p></p><p>b</p>"

    //#when
    const text = htmlToText(html)

    //#then
    expect(text).not.toContain("\n\n\n\n")
    expect(text).toContain("a")
    expect(text).toContain("b")
  })
})
