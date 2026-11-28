import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { assertZipWithinLimits } from "../../../src/tools/document-to-markdown/archive-guard"
import {
  MAX_COMPRESSION_RATIO,
  MAX_UNCOMPRESSED_BYTES,
} from "../../../src/tools/document-to-markdown/constants"
import { DocumentToolError } from "../../../src/tools/document-to-markdown/types"

interface ZipEntry {
  name: string
  data: Uint8Array
  declaredUncompressed?: number
  declaredCompressed?: number
}

const LOCAL_SIGNATURE = 0x04034b50
const CENTRAL_SIGNATURE = 0x02014b50
const EOCD_SIGNATURE = 0x06054b50

function buildZip(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let localOffset = 0

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name)
    const compressed = entry.declaredCompressed ?? entry.data.byteLength
    const uncompressed = entry.declaredUncompressed ?? entry.data.byteLength

    const local = new Uint8Array(30 + nameBytes.length + entry.data.byteLength)
    const localView = new DataView(local.buffer)
    localView.setUint32(0, LOCAL_SIGNATURE, true)
    localView.setUint16(4, 20, true)
    localView.setUint16(6, 0, true)
    localView.setUint16(8, 0, true)
    localView.setUint16(10, 0, true)
    localView.setUint16(12, 0, true)
    localView.setUint32(14, 0, true)
    localView.setUint32(18, compressed, true)
    localView.setUint32(22, uncompressed, true)
    localView.setUint16(26, nameBytes.length, true)
    localView.setUint16(28, 0, true)
    local.set(nameBytes, 30)
    local.set(entry.data, 30 + nameBytes.length)
    locals.push(local)

    const central = new Uint8Array(46 + nameBytes.length)
    const centralView = new DataView(central.buffer)
    centralView.setUint32(0, CENTRAL_SIGNATURE, true)
    centralView.setUint16(4, 20, true)
    centralView.setUint16(6, 20, true)
    centralView.setUint16(8, 0, true)
    centralView.setUint16(10, 0, true)
    centralView.setUint16(12, 0, true)
    centralView.setUint16(14, 0, true)
    centralView.setUint32(16, 0, true)
    centralView.setUint32(20, compressed, true)
    centralView.setUint32(24, uncompressed, true)
    centralView.setUint16(28, nameBytes.length, true)
    centralView.setUint16(30, 0, true)
    centralView.setUint16(32, 0, true)
    centralView.setUint16(34, 0, true)
    centralView.setUint16(36, 0, true)
    centralView.setUint32(38, 0, true)
    centralView.setUint32(42, localOffset, true)
    central.set(nameBytes, 46)
    centrals.push(central)

    localOffset += local.byteLength
  }

  const centralSize = centrals.reduce((total, part) => total + part.byteLength, 0)
  const eocd = new Uint8Array(22)
  const eocdView = new DataView(eocd.buffer)
  eocdView.setUint32(0, EOCD_SIGNATURE, true)
  eocdView.setUint16(4, 0, true)
  eocdView.setUint16(6, 0, true)
  eocdView.setUint16(8, entries.length, true)
  eocdView.setUint16(10, entries.length, true)
  eocdView.setUint32(12, centralSize, true)
  eocdView.setUint32(16, localOffset, true)
  eocdView.setUint16(20, 0, true)

  const total =
    locals.reduce((sum, part) => sum + part.byteLength, 0) +
    centralSize +
    eocd.byteLength
  const output = new Uint8Array(total)
  let cursor = 0
  for (const part of [...locals, ...centrals, eocd]) {
    output.set(part, cursor)
    cursor += part.byteLength
  }
  return output
}

function capture(run: () => void): DocumentToolError {
  try {
    run()
  } catch (error) {
    if (error instanceof DocumentToolError) return error
    throw error
  }
  throw new Error("expected DocumentToolError")
}

let sandbox: string

beforeAll(() => {
  sandbox = mkdtempSync(join(tmpdir(), "matrixx-doc-zip-"))
})

afterAll(() => {
  rmSync(sandbox, { recursive: true, force: true })
})

async function writeZip(name: string, entries: ZipEntry[]): Promise<string> {
  const path = join(sandbox, name)
  await Bun.write(path, buildZip(entries))
  return path
}

describe("assertZipWithinLimits", () => {
  test("rejects an archive declaring 300 MiB uncompressed", async () => {
    //#given a zip whose central directory declares 300 MiB uncompressed
    const path = await writeZip("bomb.docx", [
      { name: "word/document.xml", data: new Uint8Array(256), declaredUncompressed: 300 * 1024 * 1024 },
    ])
    //#when
    const error = capture(() => assertZipWithinLimits(path))
    //#then
    expect(error.code).toBe("E_ZIP_BOMB")
    expect(error.message).toContain(`uncompressed ${300 * 1024 * 1024} bytes`)
    expect(error.message).toContain(`limit ${MAX_UNCOMPRESSED_BYTES}`)
  })

  test("rejects an archive above the compression ratio limit", async () => {
    //#given 1 KiB compressed declaring 2 MiB uncompressed
    const path = await writeZip("ratio.docx", [
      {
        name: "word/document.xml",
        data: new Uint8Array(1024),
        declaredCompressed: 1024,
        declaredUncompressed: 2 * 1024 * 1024,
      },
    ])
    //#when
    const error = capture(() => assertZipWithinLimits(path))
    //#then
    expect(error.code).toBe("E_ZIP_BOMB")
    expect(error.message).toContain(`ratio 2048:1`)
    expect(error.message).toContain(`limit ${MAX_COMPRESSION_RATIO}:1`)
  })

  test("accepts a small legitimate OOXML-shaped archive", async () => {
    //#given a real stored zip resembling a docx package
    const content = new TextEncoder().encode("<Types/>")
    const path = await writeZip("legit.docx", [
      { name: "[Content_Types].xml", data: content },
      { name: "word/document.xml", data: new TextEncoder().encode("<w:document/>") },
    ])
    //#when / #then
    expect(() => assertZipWithinLimits(path)).not.toThrow()
  })

  test("rejects a ZIP64 sentinel in the central directory", async () => {
    //#given a central directory entry with the 0xFFFFFFFF sentinel
    const path = await writeZip("zip64.docx", [
      { name: "word/document.xml", data: new Uint8Array(32), declaredCompressed: 0xffffffff },
    ])
    //#when
    const error = capture(() => assertZipWithinLimits(path))
    //#then
    expect(error.code).toBe("E_ZIP_BOMB")
    expect(error.message.toLowerCase()).toContain("zip64")
  })

  test("rejects a non-zip file", async () => {
    //#given a plain text file with an archive extension
    const path = join(sandbox, "not-a-zip.docx")
    await Bun.write(path, "this is not a zip archive")
    //#when
    const error = capture(() => assertZipWithinLimits(path))
    //#then
    expect(error.code).toBe("E_ZIP_BOMB")
  })
})
