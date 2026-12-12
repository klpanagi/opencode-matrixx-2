/// <reference types="bun-types" />
/**
 * Transcript tail-scan contract for the matrix-loop completion detector.
 *
 * The detector used to read every transcript in full on each `session.idle`.
 * `scanTranscript` bounds the read to the last `tailBytes` and reports what it
 * actually did (`mode`, `bytesRead`, `jsonParses`) so the bench can gate the
 * optimization. A tail miss falls back to one full-file scan; the session-message
 * API is never touched here.
 */
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "bun:test"
import {
  DEFAULT_COMPLETION_TAIL_BYTES,
  scanTranscript,
} from "../../../src/hooks/matrix-loop/completion-promise-detector"

const TEST_DIR = mkdtempSync(join(tmpdir(), "detector-tail-"))

afterAll(() => {
  rmSync(TEST_DIR, { recursive: true, force: true })
})

function assistantLine(text: string): string {
  return JSON.stringify({ type: "assistant", content: [{ type: "text", text }] })
}

function userLine(text: string): string {
  return JSON.stringify({ type: "user", content: [{ type: "text", text }] })
}

function writeTranscript(name: string, lines: string[]): string {
  const path = join(TEST_DIR, `${name}.jsonl`)
  writeFileSync(path, `${lines.join("\n")}\n`, "utf-8")
  return path
}

function padWithAssistantLines(name: string, targetBytes: number, lastLine: string): string {
  const padding = assistantLine("still working on it")
  const lines: string[] = []
  let size = lastLine.length + 1
  while (size < targetBytes) {
    lines.push(padding)
    size += padding.length + 1
  }
  lines.push(lastLine)
  return writeTranscript(name, lines)
}

describe("scanTranscript tail mode", () => {
  it("finds a promise on the last line of a 200 KB transcript inside the tail window", () => {
    //#given a 200 KB transcript whose last line carries the promise
    const transcriptPath = padWithAssistantLines(
      "tail-hit",
      200 * 1024,
      assistantLine("finished <promise>DONE</promise>"),
    )

    //#when the detector scans only the tail window
    const result = scanTranscript(transcriptPath, "DONE", DEFAULT_COMPLETION_TAIL_BYTES)

    //#then it completes from the tail and never reads more than the window
    expect(result).toEqual(expect.objectContaining({ completed: true, mode: "tail" }))
    expect(result.bytesRead).toBeLessThanOrEqual(DEFAULT_COMPLETION_TAIL_BYTES)
    expect(result.jsonParses).toBeGreaterThan(0)
  })

  it("drops the partial first line when the tail window starts mid-line", () => {
    //#given a transcript whose tail window begins inside a long assistant line
    const longLine = assistantLine(`padding ${"x".repeat(80 * 1024)}`)
    const transcriptPath = writeTranscript("tail-boundary", [
      assistantLine("head"),
      longLine,
      assistantLine("finished <promise>DONE</promise>"),
    ])

    //#when the detector scans the tail window
    const result = scanTranscript(transcriptPath, "DONE", DEFAULT_COMPLETION_TAIL_BYTES)

    //#then the truncated first line is discarded and the promise line still matches
    expect(result).toEqual(expect.objectContaining({ completed: true, mode: "tail" }))
    expect(result.bytesRead).toBeLessThanOrEqual(DEFAULT_COMPLETION_TAIL_BYTES)
  })

  it("keeps the first complete line when the tail window starts on a line boundary", () => {
    //#given a transcript whose promise line begins exactly at the window offset
    const promiseLine = assistantLine("finished <promise>DONE</promise>")
    const trailing = [assistantLine("after one"), assistantLine("after two")]
    const padding = assistantLine("still working on it")
    const lines: string[] = []
    for (let index = 0; index < 3000; index++) lines.push(padding)
    lines.push(promiseLine, ...trailing)
    const transcriptPath = writeTranscript("tail-aligned", lines)
    const tailSegment = Buffer.byteLength(`${[promiseLine, ...trailing].join("\n")}\n`, "utf-8")

    //#when the window starts exactly on the promise line
    const result = scanTranscript(transcriptPath, "DONE", tailSegment)

    //#then the aligned first line is scanned instead of being dropped
    expect(result).toEqual(expect.objectContaining({ completed: true, mode: "tail" }))
    expect(result.bytesRead).toBeLessThanOrEqual(tailSegment)
  })
})

function padBetweenAssistantLines(
  name: string,
  targetBytes: number,
  headLine: string,
  lastLine: string,
): string {
  const padding = assistantLine("still working on it")
  const lines: string[] = [headLine]
  let size = headLine.length + lastLine.length + 2
  while (size < targetBytes) {
    lines.push(padding)
    size += padding.length + 1
  }
  lines.push(lastLine)
  return writeTranscript(name, lines)
}

describe("scanTranscript full fallback", () => {
  it("scans the whole file when only a head line carries the promise", () => {
    //#given a 200 KB transcript whose promise sits in a head line, not the tail
    const transcriptPath = padBetweenAssistantLines(
      "head-hit",
      200 * 1024,
      assistantLine("early <promise>DONE</promise>"),
      assistantLine("nothing here"),
    )

    //#when the tail window misses the promise
    const result = scanTranscript(transcriptPath, "DONE", DEFAULT_COMPLETION_TAIL_BYTES)

    //#then the detector reports a full-file scan that found it
    expect(result).toEqual(expect.objectContaining({ completed: true, mode: "full" }))
    expect(result.bytesRead).toBeGreaterThan(DEFAULT_COMPLETION_TAIL_BYTES)
  })

  it("does a single full scan when the file fits the tail window", () => {
    //#given a 1 KB transcript whose last line carries the promise
    const transcriptPath = padWithAssistantLines(
      "small-hit",
      1024,
      assistantLine("done <promise>DONE</promise>"),
    )

    //#when the detector scans with the default window
    const result = scanTranscript(transcriptPath, "DONE", DEFAULT_COMPLETION_TAIL_BYTES)

    //#then one full read is the whole scan
    expect(result).toEqual(expect.objectContaining({ completed: true, mode: "full" }))
    expect(result.bytesRead).toBe(statSync(transcriptPath).size)
  })
})

describe("scanTranscript negative cases", () => {
  it("ignores a user line that quotes the promise in both tail and full scans", () => {
    //#given a 200 KB transcript whose last line is a user entry quoting the promise
    const transcriptPath = padWithAssistantLines(
      "user-tail",
      200 * 1024,
      userLine("<promise>DONE</promise>"),
    )

    //#when the detector scans the tail and then the whole file
    const tail = scanTranscript(transcriptPath, "DONE", DEFAULT_COMPLETION_TAIL_BYTES)
    const full = scanTranscript(transcriptPath, "DONE", 0)

    //#then neither scan treats user text as completion
    expect(tail.completed).toBe(false)
    expect(full.completed).toBe(false)
    expect(full.mode).toBe("full")
  })

  it("returns false without throwing for a malformed trailing line", () => {
    //#given a transcript whose last line is truncated JSON carrying the promise text
    const transcriptPath = writeTranscript("malformed-tail", [
      assistantLine("still working"),
      '{"type":"assistant","content":"<promise>DONE</promise>"',
    ])

    //#when the detector scans with a tail window
    const tail = scanTranscript(transcriptPath, "DONE", DEFAULT_COMPLETION_TAIL_BYTES)
    const full = scanTranscript(transcriptPath, "DONE", 0)

    //#then the corrupt line is skipped and nothing escapes
    expect(tail.completed).toBe(false)
    expect(full.completed).toBe(false)
  })

  it("reports mode none for a transcript that does not exist", () => {
    //#given a transcript path that was never written
    const transcriptPath = join(TEST_DIR, "never-written.jsonl")

    //#when the detector scans it
    const result = scanTranscript(transcriptPath, "DONE", DEFAULT_COMPLETION_TAIL_BYTES)

    //#then the failure is a quiet none-mode miss
    expect(result).toEqual({ completed: false, mode: "none", bytesRead: 0, jsonParses: 0 })
  })
})
