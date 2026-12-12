import { describe, expect, test } from "bun:test"
import {
  commandHead,
  IN_PROCESS_PINNED_VERSION,
  RTK_PASSTHROUGH_COMMANDS,
} from "../../../src/hooks/rtk-bash-rewriter/constants"
import {
  IN_PROCESS_PINNED_VERSION as TABLE_PINNED_VERSION,
  REWRITE_TABLE,
  REWRITE_TABLE_SIZE,
  rewriteInProcess,
} from "../../../src/hooks/rtk-bash-rewriter/in-process-rewrite"
import { GOLDEN, PINNED_RTK_VERSION } from "./fixtures/rtk-rewrite-golden"

describe("golden corpus shape", () => {
  test("contains no passthrough class head", () => {
    //#given the ruling-3 corpus and rtk's ignore register
    //#when
    const disjoint = GOLDEN.every((row) => !RTK_PASSTHROUGH_COMMANDS.has(commandHead(row.command)))
    //#then
    expect(disjoint).toBe(true)
  })

  test("never lists which (a passthrough class)", () => {
    //#when
    const hasWhich = GOLDEN.some((row) => commandHead(row.command) === "which")
    //#then
    expect(hasWhich).toBe(false)
  })

  test("single-sources the pinned version", () => {
    //#then
    expect(PINNED_RTK_VERSION).toBe(IN_PROCESS_PINNED_VERSION)
    expect(TABLE_PINNED_VERSION).toBe(IN_PROCESS_PINNED_VERSION)
  })
})

describe("rewriteInProcess conformance", () => {
  for (const row of GOLDEN) {
    test(`rewrites '${row.command}' exactly like rtk`, () => {
      //#when
      const rewritten = rewriteInProcess(row.command, PINNED_RTK_VERSION)
      //#then
      expect(rewritten).toBe(row.expected)
    })
  }

  test("returns null on a version mismatch", () => {
    //#then
    expect(rewriteInProcess("git status", "9.9.9")).toBeNull()
  })

  test("returns null when the version probe failed", () => {
    //#then
    expect(rewriteInProcess("git status", null)).toBeNull()
  })

  test("returns null for a compound command", () => {
    //#then
    expect(rewriteInProcess("git status && ls", PINNED_RTK_VERSION)).toBeNull()
  })

  test("returns null for a no-rewrite command", () => {
    //#then: real `rtk rewrite cat` exits 1 (identity)
    expect(rewriteInProcess("cat", PINNED_RTK_VERSION)).toBeNull()
  })

  test("returns null for an unknown command", () => {
    //#then
    expect(rewriteInProcess("mytool --x", PINNED_RTK_VERSION)).toBeNull()
  })

  test("omits identity rewrites from the table", () => {
    //#then
    for (const [command, rewritten] of REWRITE_TABLE) {
      expect(rewritten).not.toBe(command)
    }
    expect(REWRITE_TABLE_SIZE).toBe(REWRITE_TABLE.size)
    expect(REWRITE_TABLE_SIZE).toBe(GOLDEN.length)
  })
})
