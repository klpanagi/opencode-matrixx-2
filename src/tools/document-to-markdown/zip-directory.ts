import { inflateRawSync } from "node:zlib"
import { ERRORS, MAX_UNCOMPRESSED_BYTES } from "./constants"
import { DocumentToolError } from "./types"

const LOCAL_SIGNATURE = 0x04034b50
const CENTRAL_SIGNATURE = 0x02014b50
const EOCD_SIGNATURE = 0x06054b50
const EOCD_MIN_SIZE = 22
const MAX_EOCD_SEARCH = 65_557
const SENTINEL_16 = 0xffff
const SENTINEL_32 = 0xffffffff
const METHOD_STORED = 0
const METHOD_DEFLATE = 8

const decoder = new TextDecoder()

export interface ZipEntry {
  name: string
  method: number
  compressedSize: number
  uncompressedSize: number
  localHeaderOffset: number
}

function invalid(reason: string): never {
  throw new DocumentToolError("E_CONVERT", ERRORS.invalidZip(reason))
}

function viewOf(buffer: Uint8Array): DataView {
  return new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
}

export function readZipDirectory(buffer: Uint8Array): ZipEntry[] {
  if (buffer.byteLength < EOCD_MIN_SIZE) {
    invalid("shorter than an end-of-central-directory record")
  }

  const view = viewOf(buffer)
  const searchStart = Math.max(0, buffer.byteLength - MAX_EOCD_SEARCH)
  let eocdOffset = -1
  for (let index = buffer.byteLength - EOCD_MIN_SIZE; index >= searchStart; index--) {
    if (view.getUint32(index, true) === EOCD_SIGNATURE) {
      eocdOffset = index
      break
    }
  }
  if (eocdOffset < 0) {
    invalid("no end-of-central-directory record")
  }

  const entryCount = view.getUint16(eocdOffset + 10, true)
  const centralSize = view.getUint32(eocdOffset + 12, true)
  const centralOffset = view.getUint32(eocdOffset + 16, true)
  if (
    entryCount === SENTINEL_16 ||
    centralSize === SENTINEL_32 ||
    centralOffset === SENTINEL_32
  ) {
    throw new DocumentToolError("E_ZIP64", ERRORS.zip64)
  }
  if (centralOffset + centralSize > buffer.byteLength) {
    invalid("central directory is truncated")
  }

  const entries: ZipEntry[] = []
  let position = centralOffset
  for (let index = 0; index < entryCount; index++) {
    if (position + 46 > buffer.byteLength) {
      invalid("central directory entry is truncated")
    }
    if (view.getUint32(position, true) !== CENTRAL_SIGNATURE) {
      invalid("central directory entry signature mismatch")
    }

    const method = view.getUint16(position + 10, true)
    const compressedSize = view.getUint32(position + 20, true)
    const uncompressedSize = view.getUint32(position + 24, true)
    if (compressedSize === SENTINEL_32 || uncompressedSize === SENTINEL_32) {
      throw new DocumentToolError("E_ZIP64", ERRORS.zip64)
    }

    const nameLength = view.getUint16(position + 28, true)
    const extraLength = view.getUint16(position + 30, true)
    const commentLength = view.getUint16(position + 32, true)
    const localHeaderOffset = view.getUint32(position + 42, true)
    const nameStart = position + 46
    const nameEnd = nameStart + nameLength
    if (nameEnd > buffer.byteLength) {
      invalid("central directory entry name is truncated")
    }

    entries.push({
      name: decoder.decode(buffer.subarray(nameStart, nameEnd)),
      method,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    })
    position = nameEnd + extraLength + commentLength
  }

  return entries
}

export function readZipEntry(buffer: Uint8Array, entry: ZipEntry): Uint8Array {
  if (entry.name.startsWith("/") || entry.name.includes("..")) {
    throw new DocumentToolError("E_CONVERT", ERRORS.zipSlip(entry.name))
  }
  if (entry.uncompressedSize > MAX_UNCOMPRESSED_BYTES) {
    throw new DocumentToolError(
      "E_CONVERT",
      ERRORS.zipEntryTooLarge(entry.name, entry.uncompressedSize),
    )
  }

  const view = viewOf(buffer)
  const offset = entry.localHeaderOffset
  if (offset < 0 || offset + 30 > buffer.byteLength) {
    invalid(`local header for ${entry.name} is truncated`)
  }
  if (view.getUint32(offset, true) !== LOCAL_SIGNATURE) {
    invalid(`local header for ${entry.name} has a bad signature`)
  }

  const nameLength = view.getUint16(offset + 26, true)
  const extraLength = view.getUint16(offset + 28, true)
  const dataStart = offset + 30 + nameLength + extraLength
  const dataEnd = dataStart + entry.compressedSize
  if (dataEnd > buffer.byteLength) {
    invalid(`payload for ${entry.name} is truncated`)
  }
  const payload = buffer.subarray(dataStart, dataEnd)

  if (entry.method === METHOD_STORED) {
    if (entry.uncompressedSize > payload.byteLength) {
      invalid(`stored payload for ${entry.name} is shorter than its declared size`)
    }
    return new Uint8Array(payload.subarray(0, entry.uncompressedSize))
  }

  if (entry.method === METHOD_DEFLATE) {
    let inflated: Uint8Array
    try {
      inflated = new Uint8Array(
        inflateRawSync(payload, { maxOutputLength: MAX_UNCOMPRESSED_BYTES }),
      )
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      invalid(`cannot inflate ${entry.name}: ${reason}`)
    }
    if (inflated.byteLength > MAX_UNCOMPRESSED_BYTES) {
      throw new DocumentToolError(
        "E_CONVERT",
        ERRORS.zipEntryTooLarge(entry.name, inflated.byteLength),
      )
    }
    return inflated
  }

  throw new DocumentToolError("E_CONVERT", ERRORS.unsupportedZipMethod(entry.method))
}
