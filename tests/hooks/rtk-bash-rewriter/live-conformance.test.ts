/**
 * Opt-in live conformance: the in-process table must match the real `rtk`
 * binary. Skips entirely when rtk is absent or its version differs from the
 * pinned table version, so CI does not require the binary.
 */
import { describe, expect, test } from "bun:test"
import { rewriteInProcess } from "../../../src/hooks/rtk-bash-rewriter/in-process-rewrite"
import { GOLDEN, PINNED_RTK_VERSION } from "./fixtures/rtk-rewrite-golden"

function rtkVersion(binary: string): string | null {
  try {
    const result = Bun.spawnSync([binary, "--version"], { stdout: "pipe", stderr: "pipe", timeout: 1000 })
    if (result.exitCode !== 0) return null
    return /rtk (\S+)/.exec(result.stdout.toString())?.[1] ?? null
  } catch {
    return null
  }
}

const binary = Bun.which("rtk")
const version = binary === null ? null : rtkVersion(binary)
const live = binary !== null && version === PINNED_RTK_VERSION

describe("live rtk conformance", () => {
  for (const row of GOLDEN) {
    test.skipIf(!live)(`matches live rtk for '${row.command}'`, () => {
      //#given the real binary at the pinned version
      //#when
      const result = Bun.spawnSync([binary ?? "rtk", "rewrite", row.command], {
        stdout: "pipe",
        stderr: "pipe",
        timeout: 5000,
      })
      const expected =
        result.exitCode === 0 || result.exitCode === 3 ? result.stdout.toString().trim() : row.command
      //#then
      expect(expected).toBe(row.expected)
      expect(rewriteInProcess(row.command, PINNED_RTK_VERSION)).toBe(expected)
    })
  }
})
