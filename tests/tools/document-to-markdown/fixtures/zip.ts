/// <reference types="bun-types" />
import { deflateRawSync } from "node:zlib"

export interface ZipFixtureFile {
  name: string
  data: Uint8Array
  declaredUncompressed?: number
  declaredCompressed?: number
}

export interface BuildZipOptions {
  deflate?: boolean
}

const LOCAL_SIGNATURE = 0x04034b50
const CENTRAL_SIGNATURE = 0x02014b50
const EOCD_SIGNATURE = 0x06054b50
const METHOD_STORED = 0
const METHOD_DEFLATE = 8

const encoder = new TextEncoder()

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index++) {
    let value = index
    for (let bit = 0; bit < 8; bit++) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of data) {
    crc = (crcTable[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function concatenate(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0)
  const output = new Uint8Array(total)
  let cursor = 0
  for (const part of parts) {
    output.set(part, cursor)
    cursor += part.byteLength
  }
  return output
}

export function buildZip(files: ZipFixtureFile[], options: BuildZipOptions = {}): Uint8Array {
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let localOffset = 0

  for (const file of files) {
    const nameBytes = encoder.encode(file.name)
    const method = options.deflate ? METHOD_DEFLATE : METHOD_STORED
    const payload = options.deflate ? new Uint8Array(deflateRawSync(file.data)) : file.data
    const compressed = file.declaredCompressed ?? payload.byteLength
    const uncompressed = file.declaredUncompressed ?? file.data.byteLength
    const checksum = crc32(file.data)

    const local = new Uint8Array(30 + nameBytes.length + payload.byteLength)
    const localView = new DataView(local.buffer, local.byteOffset, local.byteLength)
    localView.setUint32(0, LOCAL_SIGNATURE, true)
    localView.setUint16(4, 20, true)
    localView.setUint16(6, 0, true)
    localView.setUint16(8, method, true)
    localView.setUint16(10, 0, true)
    localView.setUint16(12, 0, true)
    localView.setUint32(14, checksum, true)
    localView.setUint32(18, compressed, true)
    localView.setUint32(22, uncompressed, true)
    localView.setUint16(26, nameBytes.length, true)
    localView.setUint16(28, 0, true)
    local.set(nameBytes, 30)
    local.set(payload, 30 + nameBytes.length)
    locals.push(local)

    const central = new Uint8Array(46 + nameBytes.length)
    const centralView = new DataView(central.buffer, central.byteOffset, central.byteLength)
    centralView.setUint32(0, CENTRAL_SIGNATURE, true)
    centralView.setUint16(4, 20, true)
    centralView.setUint16(6, 20, true)
    centralView.setUint16(8, 0, true)
    centralView.setUint16(10, method, true)
    centralView.setUint16(12, 0, true)
    centralView.setUint16(14, 0, true)
    centralView.setUint32(16, checksum, true)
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

  const centralSize = centrals.reduce((sum, part) => sum + part.byteLength, 0)
  const eocd = new Uint8Array(22)
  const eocdView = new DataView(eocd.buffer, eocd.byteOffset, eocd.byteLength)
  eocdView.setUint32(0, EOCD_SIGNATURE, true)
  eocdView.setUint16(4, 0, true)
  eocdView.setUint16(6, 0, true)
  eocdView.setUint16(8, files.length, true)
  eocdView.setUint16(10, files.length, true)
  eocdView.setUint32(12, centralSize, true)
  eocdView.setUint32(16, localOffset, true)
  eocdView.setUint16(20, 0, true)

  return concatenate([...locals, ...centrals, eocd])
}
