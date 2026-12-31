/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  MODE_REGISTRY,
  PROCESS_MODE_IDS,
  PROCESS_STAGES,
} from "../../../src/features/process-contract"

const REPO_ROOT = join(import.meta.dir, "..", "..", "..")
const ORCHESTRATION_DOC = join(REPO_ROOT, "docs", "guides", "orchestration.md")
const QUALITY_DOC = join(REPO_ROOT, "docs", "guides", "quality.md")

function parseModeTable(markdown: string): Map<string, string[]> {
  const lines = markdown.split("\n")
  const headerIndex = lines.findIndex((line) => /^\|\s*Mode\s*\|\s*Stages\s*\|/.test(line.trim()))
  if (headerIndex === -1) throw new Error("mode table header not found")
  const rows = new Map<string, string[]>()
  for (let index = headerIndex + 2; index < lines.length; index += 1) {
    const line = (lines[index] ?? "").trim()
    if (!line.startsWith("|")) break
    const match = /^\|\s*`([^`]+)`\s*\|(.*)\|\s*$/.exec(line)
    if (!match) continue
    const cells = match[2].split("|").map((cell) => cell.trim())
    rows.set(match[1], cells)
  }
  return rows
}

function normalizeStagesCell(raw: string): string {
  const stripped = raw.replace(/^all 7:?\s*/, "").trim()
  return stripped.length === 0 ? PROCESS_STAGES.join(" → ") : stripped
}

function stripTicks(value: string | undefined): string {
  return (value ?? "").replace(/`/g, "")
}

function assertModeTable(markdown: string, splitArtifacts: boolean): void {
  const rows = parseModeTable(markdown)
  expect([...rows.keys()].sort()).toEqual([...PROCESS_MODE_IDS].sort())
  for (const id of PROCESS_MODE_IDS) {
    const mode = MODE_REGISTRY[id]
    const cells = rows.get(id)
    expect(cells).toBeDefined()
    const [stagesCell, firstArtifact, secondArtifact] = cells ?? []
    expect(normalizeStagesCell(stagesCell ?? "")).toBe(mode.stages.join(" → "))
    if (splitArtifacts) {
      expect(stripTicks(firstArtifact)).toBe(mode.entryArtifact)
      expect(stripTicks(secondArtifact)).toBe(mode.exitArtifact)
    } else {
      const [entry, ...exitParts] = stripTicks(firstArtifact).split(" → ")
      expect(entry).toBe(mode.entryArtifact)
      expect(exitParts.join(" → ")).toBe(mode.exitArtifact)
    }
  }
}

describe("docs mode tables stay in sync with MODE_REGISTRY", () => {
  test("orchestration.md modes table matches every registry stage and artifact", () => {
    assertModeTable(readFileSync(ORCHESTRATION_DOC, "utf-8"), false)
  })
  test("quality.md modes table matches every registry stage, entry and exit", () => {
    assertModeTable(readFileSync(QUALITY_DOC, "utf-8"), true)
  })
})
