import { closeSync, openSync, readSync, statSync } from "node:fs"
import { ERRORS, MAX_COMPRESSION_RATIO, MAX_UNCOMPRESSED_BYTES } from "./constants"
import { type ArchiveGuardDeps, DocumentToolError } from "./types"
import { readZipDirectory, type ZipEntry } from "./zip-directory"

const defaultDeps: ArchiveGuardDeps = { statSync, openSync, readSync, closeSync }

export function assertZipWithinLimits(
  absolutePath: string,
  deps: ArchiveGuardDeps = defaultDeps,
): void {
  const size = deps.statSync(absolutePath).size
  const buffer = new Uint8Array(size)
  const fd = deps.openSync(absolutePath, "r")
  try {
    let total = 0
    while (total < size) {
      const read = deps.readSync(fd, buffer, total, size - total, total)
      if (read <= 0) {
        break
      }
      total += read
    }
    if (total !== size) {
      throw new DocumentToolError("E_ZIP_BOMB", ERRORS.invalidArchive(absolutePath))
    }
  } finally {
    deps.closeSync(fd)
  }

  let entries: ZipEntry[]
  try {
    entries = readZipDirectory(buffer)
  } catch (error) {
    if (error instanceof DocumentToolError) {
      if (error.code === "E_ZIP64") {
        throw new DocumentToolError("E_ZIP_BOMB", ERRORS.zip64)
      }
      throw new DocumentToolError("E_ZIP_BOMB", ERRORS.invalidArchive(absolutePath))
    }
    throw error
  }

  let totalUncompressed = 0
  let totalCompressed = 0
  for (const entry of entries) {
    totalCompressed += entry.compressedSize
    totalUncompressed += entry.uncompressedSize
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
