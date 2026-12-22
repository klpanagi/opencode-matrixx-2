/**
 * T12 — findOraclePlans stat-hoist regression tests.
 *
 * Spy on fs.statSync to prove each plan file is stat'ed exactly once
 * (the old sort comparator stat'ed both operands on every comparison),
 * while preserving descending mtime order, archive exclusion, and
 * catch-all `[]` error handling.
 */
import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import * as fs from "node:fs"
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PLANS_ARCHIVE_DIR_NAME } from "../../../src/features/mission-state/constants"
import { findOraclePlans } from "../../../src/features/mission-state/storage"

let projectDir = ""
let plansDir = ""

const cjsFs = createRequire(import.meta.url)("node:fs") as typeof import("node:fs")

interface StatSpy {
  callCount: () => number
  paths: () => string[]
  restore: () => void
}

// The pre-change comparator calls require("node:fs").statSync while ESM
// callers use the imported binding, so spy on both module views.
function createStatSpy(onCall?: () => never): StatSpy {
  const esmSpy = spyOn(fs, "statSync")
  const cjsSpy = spyOn(cjsFs, "statSync")
  if (onCall) {
    esmSpy.mockImplementation(onCall)
    cjsSpy.mockImplementation(onCall)
  }
  return {
    callCount: () => esmSpy.mock.calls.length + cjsSpy.mock.calls.length,
    paths: () =>
      [...esmSpy.mock.calls, ...cjsSpy.mock.calls].map((call) => String(call[0])),
    restore: () => {
      esmSpy.mockRestore()
      cjsSpy.mockRestore()
    },
  }
}

function makeProject(): void {
  projectDir = mkdtempSync(join(tmpdir(), "find-oracle-plans-"))
  plansDir = join(projectDir, ".matrixx", "plans")
  mkdirSync(plansDir, { recursive: true })
}

function writePlan(name: string, mtimeMs?: number): string {
  const planPath = join(plansDir, name)
  writeFileSync(planPath, "- [ ] task", "utf-8")
  if (mtimeMs !== undefined) utimesSync(planPath, new Date(mtimeMs), new Date(mtimeMs))
  return planPath
}

beforeEach(makeProject)

afterEach(() => {
  if (projectDir && existsSync(projectDir)) rmSync(projectDir, { recursive: true, force: true })
  projectDir = ""
  plansDir = ""
})

describe("findOraclePlans stat hoist", () => {
  test("stats each plan exactly once and keeps descending mtime order", () => {
    //#given N plan files with distinct modification times added out of order
    const mtimes = [4000, 1000, 8000, 3000, 7000, 2000, 6000, 5000]
    const paths = mtimes.map((mtime, i) => writePlan(`plan-${String(i).padStart(2, "0")}.md`, mtime))
    const expectedOrder = paths
      .map((path, index) => ({ path, mtime: mtimes[index] ?? 0 }))
      .sort((a, b) => b.mtime - a.mtime)
      .map((entry) => entry.path)
    const statSpy = createStatSpy()

    try {
      //#when listing oracle plans
      const result = findOraclePlans(projectDir)

      //#then each plan was stat'ed once and ordering is newest-first
      expect(statSpy.callCount()).toBe(mtimes.length)
      expect(result).toEqual(expectedOrder)
    } finally {
      statSpy.restore()
    }
  })

  test("stat paths are each plan exactly once (no comparator repeats)", () => {
    //#given N plans added out of mtime order
    const paths = [3000, 1000, 5000, 2000, 4000].map((mtime, i) =>
      writePlan(`file-${i}.md`, mtime),
    )
    const statSpy = createStatSpy()

    try {
      //#when
      findOraclePlans(projectDir)

      //#then every call targets a distinct plan path
      const statPaths = statSpy.paths()
      expect(new Set(statPaths).size).toBe(paths.length)
      expect(new Set(statPaths)).toEqual(new Set(paths))
    } finally {
      statSpy.restore()
    }
  })

  test("excludes archive directory and non-markdown files from listing and stat calls", () => {
    //#given a plan, a non-markdown file, and an archived plan
    const planPath = writePlan("current.md", 3000)
    writeFileSync(join(plansDir, "notes.txt"), "not a plan", "utf-8")
    const archiveDir = join(plansDir, PLANS_ARCHIVE_DIR_NAME)
    mkdirSync(archiveDir, { recursive: true })
    writeFileSync(join(archiveDir, "old.md"), "- [ ] old", "utf-8")
    const statSpy = createStatSpy()

    try {
      //#when
      const result = findOraclePlans(projectDir)

      //#then only the top-level markdown plan is returned and stat'ed
      expect(result).toEqual([planPath])
      expect(statSpy.callCount()).toBe(1)
      expect(statSpy.paths()).toEqual([planPath])
    } finally {
      statSpy.restore()
    }
  })

  test("returns [] when statSync throws", () => {
    //#given a plan file whose stat fails
    writePlan("broken.md", 1000)
    const statSpy = createStatSpy(() => {
      throw new Error("forced stat failure")
    })

    try {
      //#when
      const result = findOraclePlans(projectDir)

      //#then outer catch swallows the error
      expect(result).toEqual([])
    } finally {
      statSpy.restore()
    }
  })

  test("returns [] when readdirSync throws", () => {
    //#given a plans directory whose listing fails
    writePlan("plan.md", 1000)
    const readdirSpy = spyOn(fs, "readdirSync").mockImplementation(() => {
      throw new Error("forced readdir failure")
    })

    try {
      //#when
      const result = findOraclePlans(projectDir)

      //#then outer catch returns an empty list
      expect(result).toEqual([])
    } finally {
      readdirSpy.mockRestore()
    }
  })

  test("returns [] when the plans directory is missing", () => {
    //#given a project without a plans directory
    const emptyProject = mkdtempSync(join(tmpdir(), "find-oracle-plans-empty-"))
    try {
      //#when
      const result = findOraclePlans(emptyProject)

      //#then
      expect(result).toEqual([])
    } finally {
      rmSync(emptyProject, { recursive: true, force: true })
    }
  })
})
