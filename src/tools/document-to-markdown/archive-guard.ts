import { closeSync, openSync, readSync, statSync } from "node:fs"
import {
  ERRORS,
  MAX_COMPRESSION_RATIO,
  MAX_UNCOMPRESSED_BYTES,
} from "./constants"
import { type ArchiveGuardDeps, DocumentToolError } from "./types"

const EOCD_SIGNATURE = 0x06054b50
const CENTRAL_SIGNATURE = 0x02014b50
const EOCD_MIN_SIZE = 22
const MAX_EOCD_SEARCH = 65_557
const SENTINEL_16 = 0xffff
const SENTINEL_32 = 0xffffffff

const defaultDeps: ArchiveGuardDeps = { statSync, openSync, readSync, closeSync }

export function assertZipWithinLimits(
  absolutePath: string,
  deps: ArchiveGuardDeps = defaultDeps,
): void {
  const size = deps.statSync(absolutePath).size
  const windowLength = Math.min(size, MAX_EOCD_SEARCH)
  const windowStart = size - windowLength
  const buffer = new Uint8Array(windowLength)

  const fd = deps.openSync(absolutePath, "r")
  try {
    deps.readSync(fd, buffer, 0, windowLength, windowStart)
  } finally {
    deps.closeSync(fd)
  }

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  let eocdOffset = -1
  for (let index = buffer.byteLength - EOCD_MIN_SIZE; index >= 0; index--) {
    if (view.getUint32(index, true) === EOCD_SIGNATURE) {
      eocdOffset = index
      break
    }
  }
  if (eocdOffset < 0) {
    throw new DocumentToolError("E_ZIP_BOMB", ERRORS.invalidArchive(absolutePath))
  }

  const entryCount = view.getUint16(eocdOffset + 10, true)
  const centralSize = view.getUint32(eocdOffset + 12, true)
  const centralOffset = view.getUint32(eocdOffset + 16, true)
  if (
    entryCount === SENTINEL_16 ||
    centralSize === SENTINEL_32 ||
    centralOffset === SENTINEL_32
  ) {
    throw new DocumentToolError("E_ZIP_BOMB", ERRORS.zip64)
  }

  let position = centralOffset - windowStart
  let totalUncompressed = 0
  let totalCompressed = 0
  for (let index = 0; index < entryCount; index++) {
    if (position < 0 || position + 46 > buffer.byteLength) {
      throw new DocumentToolError("E_ZIP_BOMB", ERRORS.invalidArchive(absolutePath))
    }
    if (view.getUint32(position, true) !== CENTRAL_SIGNATURE) {
      throw new DocumentToolError("E_ZIP_BOMB", ERRORS.invalidArchive(absolutePath))
    }

    const compressed = view.getUint32(position + 20, true)
    const uncompressed = view.getUint32(position + 24, true)
    if (compressed === SENTINEL_32 || uncompressed === SENTINEL_32) {
      throw new DocumentToolError("E_ZIP_BOMB", ERRORS.zip64)
    }

    totalCompressed += compressed
    totalUncompressed += uncompressed

    const nameLength = view.getUint16(position + 28, true)
    const extraLength = view.getUint16(position + 30, true)
    const commentLength = view.getUint16(position + 32, true)
    position += 46 + nameLength + extraLength + commentLength
  }

  const ratio = totalUncompressed / Math.max(1, totalCompressed)
  if (totalUncompressed > MAX_UNCOMPRESSED_BYTES || ratio > MAX_COMPRESSION_RATIO) {
    throw new DocumentToolError(
      "E_ZIP_BOMB",
      ERRORS.zipBomb(totalUncompressed, formatRatio(ratio)),
    )
  }
}

function formatRatio(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}
