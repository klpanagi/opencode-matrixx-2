/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { MAX_UNCOMPRESSED_BYTES } from "../../../src/tools/document-to-markdown/constants"
import { DocumentToolError } from "../../../src/tools/document-to-markdown/types"
import { readZipDirectory, readZipEntry } from "../../../src/tools/document-to-markdown/zip-directory"
import { buildZip } from "./fixtures/zip"

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function documentXml(): Uint8Array {
  return encoder.encode("<w:document><w:body><w:p/></w:body></w:document>")
}

describe("readZipDirectory", () => {
  test("lists stored entries with their declared sizes and offsets", () => {
    //#given a stored zip with two members
    const zip = buildZip([
      { name: "word/document.xml", data: documentXml() },
      { name: "meta.txt", data: encoder.encode("hello") },
    ])

    //#when
    const entries = readZipDirectory(zip)

    //#then
    expect(entries.map((entry) => entry.name)).toEqual(["word/document.xml", "meta.txt"])
    expect(entries[0]?.method).toBe(0)
    expect(entries[0]?.uncompressedSize).toBe(documentXml().byteLength)
    expect(entries[1]?.localHeaderOffset).toBeGreaterThan(0)
  })

  test("rejects bytes that are not a zip archive", () => {
    //#given arbitrary non-zip bytes
    const garbage = encoder.encode("this is not a zip archive")

    //#when
    let caught: unknown
    try {
      readZipDirectory(garbage)
    } catch (error) {
      caught = error
    }

    //#then
    expect(caught).toBeInstanceOf(DocumentToolError)
    expect((caught as DocumentToolError).code).toBe("E_CONVERT")
  })
})

describe("readZipEntry", () => {
  test("roundtrips a stored entry", () => {
    //#given a stored zip
    const zip = buildZip([{ name: "word/document.xml", data: documentXml() }])

    //#when
    const [entry] = readZipDirectory(zip)
    const data = readZipEntry(zip, entry as NonNullable<typeof entry>)

    //#then
    expect(decoder.decode(data)).toBe(decoder.decode(documentXml()))
  })

  test("roundtrips a deflated entry", () => {
    //#given a deflated zip whose payload is highly compressible
    const payload = encoder.encode("word ".repeat(200))
    const zip = buildZip([{ name: "word/document.xml", data: payload }], { deflate: true })

    //#when
    const [entry] = readZipDirectory(zip)
    const data = readZipEntry(zip, entry as NonNullable<typeof entry>)

    //#then
    expect(entry?.method).toBe(8)
    expect(entry?.compressedSize).toBeLessThan(entry?.uncompressedSize ?? 0)
    expect(decoder.decode(data)).toBe(decoder.decode(payload))
  })

  test("rejects a zip-slip entry name", () => {
    //#given an archive whose member escapes the extraction root
    const zip = buildZip([{ name: "../evil.xml", data: encoder.encode("<evil/>") }])

    //#when
    const [entry] = readZipDirectory(zip)
    let caught: unknown
    try {
      readZipEntry(zip, entry as NonNullable<typeof entry>)
    } catch (error) {
      caught = error
    }

    //#then
    expect(caught).toBeInstanceOf(DocumentToolError)
    expect((caught as DocumentToolError).code).toBe("E_CONVERT")
    expect((caught as DocumentToolError).message).toContain("../evil.xml")
  })

  test("rejects an entry whose declared size exceeds the uncompressed cap", () => {
    //#given a stored entry declaring more bytes than the cap allows
    const zip = buildZip([{ name: "word/document.xml", data: encoder.encode("tiny") }])
    const [entry] = readZipDirectory(zip)
    const oversized = {
      ...(entry as NonNullable<typeof entry>),
      uncompressedSize: MAX_UNCOMPRESSED_BYTES + 1,
    }

    //#when
    let caught: unknown
    try {
      readZipEntry(zip, oversized)
    } catch (error) {
      caught = error
    }

    //#then
    expect(caught).toBeInstanceOf(DocumentToolError)
    expect((caught as DocumentToolError).code).toBe("E_CONVERT")
    expect((caught as DocumentToolError).message).toContain(String(MAX_UNCOMPRESSED_BYTES))
  })
})
