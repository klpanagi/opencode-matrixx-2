/**
 * CLI contract for `script/bench-perf-opt.ts`.
 *
 * The harness is a plain script (`bun script/bench-perf-opt.ts --item <1..4>
 * --mode <before|after>`), so every assertion drives it through a subprocess in
 * a throwaway working directory. Bad arguments must print usage to stderr and
 * exit non-zero WITHOUT creating the evidence directory; a valid run writes
 * `.matrixx/evidence/perf-opt/item-<N>-<mode>.txt` with the provenance header.
 */
import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const SCRIPT = join(import.meta.dir, "../../script/bench-perf-opt.ts")
const EVIDENCE_REL = join(".matrixx", "evidence", "perf-opt")

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "bench-perf-opt-"))
  tempDirs.push(dir)
  return dir
}

function run(args: string[], cwd: string): { code: number; stdout: string; stderr: string } {
  const proc = Bun.spawnSync([process.execPath, SCRIPT, ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  })
  return {
    code: proc.exitCode ?? -1,
    stdout: proc.stdout.toString(),
    stderr: proc.stderr.toString(),
  }
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("bench-perf-opt argument validation", () => {
  test("rejects an out-of-range item without writing evidence", () => {
    //#given
    const cwd = makeTempDir()
    //#when
    const result = run(["--item", "9", "--mode", "before"], cwd)
    //#then
    expect(result.code).not.toBe(0)
    expect(result.stderr).toContain("usage:")
    expect(existsSync(join(cwd, ".matrixx"))).toBe(false)
  })

  test("rejects an invalid mode without writing evidence", () => {
    //#given
    const cwd = makeTempDir()
    //#when
    const result = run(["--item", "2", "--mode", "later"], cwd)
    //#then
    expect(result.code).not.toBe(0)
    expect(result.stderr).toContain("usage:")
    expect(existsSync(join(cwd, ".matrixx"))).toBe(false)
  })

  test("rejects a missing mode without writing evidence", () => {
    //#given
    const cwd = makeTempDir()
    //#when
    const result = run(["--item", "2"], cwd)
    //#then
    expect(result.code).not.toBe(0)
    expect(result.stderr).toContain("usage:")
    expect(existsSync(join(cwd, ".matrixx"))).toBe(false)
  })
})

describe("bench-perf-opt evidence", () => {
  test("writes a counts-only evidence file with a HEAD/timestamp header", () => {
    //#given
    const cwd = makeTempDir()
    //#when
    const result = run(["--item", "2", "--mode", "before"], cwd)
    //#then
    expect(result.code).toBe(0)
    const evidencePath = join(cwd, EVIDENCE_REL, "item-2-before.txt")
    expect(existsSync(evidencePath)).toBe(true)
    const body = readFileSync(evidencePath, "utf-8")
    expect(body).toContain("# item=2 mode=before")
    expect(body).toMatch(/^# git_head=\S+$/m)
    expect(body).toMatch(/^# timestamp=\d{4}-\d{2}-\d{2}T/m)
    expect(body).toContain("# runs=5")
    expect(body).toMatch(/^eligible_spawns=\d+$/m)
    expect(body).toMatch(/^passthrough_spawns=\d+$/m)
    expect(body).toMatch(/^rewrites_changed=\d+$/m)
  })
})

describe("bench-perf-opt item 1", () => {
  test("compacts every entrypoint skills section without losing names", () => {
    //#given a throwaway working directory
    const cwd = makeTempDir()
    //#when both modes run through the real agent entrypoints
    const before = run(["--item", "1", "--mode", "before"], cwd)
    const after = run(["--item", "1", "--mode", "after"], cwd)
    //#then both write gate counters
    expect(before.code).toBe(0)
    expect(after.code).toBe(0)
    const beforeBody = readFileSync(join(cwd, EVIDENCE_REL, "item-1-before.txt"), "utf-8")
    const afterBody = readFileSync(join(cwd, EVIDENCE_REL, "item-1-after.txt"), "utf-8")
    const gate = (body: string, key: string): number =>
      Number(new RegExp(`^${key}=(\\d+)$`, "m").exec(body)?.[1] ?? Number.NaN)
    const sectionKeys = ["morpheus_section_chars", "keymaker_section_chars", "niobe_section_chars"]
    for (const key of sectionKeys) {
      expect(gate(beforeBody, key)).toBeGreaterThan(5_000)
      expect(gate(afterBody, key)).toBeLessThanOrEqual(5_000)
    }
    const builtin = gate(afterBody, "builtin_skills")
    expect(builtin).toBeGreaterThan(0)
    expect(gate(afterBody, "skill_names_rendered")).toBe(builtin)
    expect(gate(beforeBody, "skill_names_rendered")).toBe(builtin)
  })
})

describe("bench-perf-opt item 3 transcript tail", () => {
  function readMetric(body: string, key: string): number {
    const match = new RegExp(`^${key}=(\\d+)$`, "m").exec(body)
    return match ? Number(match[1]) : Number.NaN
  }

  test("after mode bounds the 1 MB read and reports tail mode on 200 KB and 1 MB", () => {
    //#given
    const cwd = makeTempDir()

    //#when
    const result = run(["--item", "3", "--mode", "after"], cwd)

    //#then
    expect(result.code).toBe(0)
    const evidencePath = join(cwd, EVIDENCE_REL, "item-3-after.txt")
    expect(existsSync(evidencePath)).toBe(true)
    const body = readFileSync(evidencePath, "utf-8")
    expect(body).toContain("# item=3 mode=after")
    expect(body).toContain("# runs=5")
    expect(readMetric(body, "t1mb_bytes_read")).toBeLessThanOrEqual(65536)
    expect(readMetric(body, "t200kb_bytes_read")).toBeLessThanOrEqual(65536)
    expect(body).toMatch(/^t1mb_mode=tail$/m)
    expect(body).toMatch(/^t200kb_mode=tail$/m)
    expect(body).toMatch(/^t1kb_mode=full$/m)
    expect(readMetric(body, "t1kb_api_calls")).toBe(0)
    expect(readMetric(body, "t1mb_api_calls")).toBe(0)
    expect(readMetric(body, "t1mb_completed")).toBe(1)
    expect(body).toMatch(/^t1mb_nopromise_mode=full$/m)
    expect(readMetric(body, "t1mb_nopromise_bytes_read")).toBeGreaterThan(1_000_000)
    expect(readMetric(body, "t1mb_nopromise_bytes_read")).toBeGreaterThan(readMetric(body, "t1mb_bytes_read"))
    expect(readMetric(body, "t1mb_nopromise_completed")).toBe(0)
    expect(readMetric(body, "t1mb_nopromise_api_calls")).toBe(0)
    expect(body).toMatch(/^tradeoff=.*R4.*$/m)
  })

  test("before mode reads the whole file for every transcript", () => {
    //#given
    const cwd = makeTempDir()

    //#when
    const result = run(["--item", "3", "--mode", "before"], cwd)

    //#then
    expect(result.code).toBe(0)
    const body = readFileSync(join(cwd, EVIDENCE_REL, "item-3-before.txt"), "utf-8")
    expect(body).toContain("# item=3 mode=before")
    expect(readMetric(body, "t1mb_bytes_read")).toBeGreaterThan(65536)
    expect(readMetric(body, "t200kb_bytes_read")).toBeGreaterThan(65536)
    expect(body).toMatch(/^t1mb_mode=full$/m)
    expect(body).toMatch(/^t200kb_mode=full$/m)
    expect(readMetric(body, "t1mb_api_calls")).toBe(0)
    expect(readMetric(body, "t1mb_completed")).toBe(1)
    expect(body).toMatch(/^t1mb_nopromise_mode=full$/m)
    expect(readMetric(body, "t1mb_nopromise_bytes_read")).toBeGreaterThan(1_000_000)
    expect(readMetric(body, "t1mb_nopromise_completed")).toBe(0)
  })
})

describe("bench-perf-opt item 4", () => {
  test("measures rule-content cache reads before and after with identical injections", () => {
    //#given a throwaway working directory
    const cwd = makeTempDir()
    //#when both modes run
    const before = run(["--item", "4", "--mode", "before"], cwd)
    const after = run(["--item", "4", "--mode", "after"], cwd)
    //#then both write gate counters
    expect(before.code).toBe(0)
    expect(after.code).toBe(0)
    const beforeBody = readFileSync(join(cwd, EVIDENCE_REL, "item-4-before.txt"), "utf-8")
    const afterBody = readFileSync(join(cwd, EVIDENCE_REL, "item-4-after.txt"), "utf-8")
    const gate = (body: string, key: string): number =>
      Number(new RegExp(`^${key}=(\\d+)$`, "m").exec(body)?.[1] ?? Number.NaN)
    expect(gate(beforeBody, "content_reads")).toBe(100)
    expect(gate(afterBody, "content_reads")).toBe(20)
    expect(gate(beforeBody, "bytes_read")).toBe(gate(afterBody, "bytes_read") * 5)
    expect(gate(beforeBody, "stat_calls")).toBe(100)
    expect(gate(afterBody, "stat_calls")).toBe(100)
    expect(gate(beforeBody, "rules_injected")).toBe(100)
    expect(gate(afterBody, "rules_injected")).toBe(100)
  })
})

