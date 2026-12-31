/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  isPlanContentComplete,
  isPlanFileComplete,
} from "../../../src/features/mission-state/completion"
import {
  readMissionState,
  rotateMissionIfComplete,
  writeMissionState,
} from "../../../src/features/mission-state/storage"
import type { MissionState } from "../../../src/features/mission-state/types"
import { serializePlanFrontMatter } from "../../../src/features/plan-contract"
import { classifyPlans } from "../../../src/hooks/start-work/plan-filter"

function frontMatter(status: "pending" | "in_progress" | "completed"): string {
  return `${serializePlanFrontMatter({ status, revision: 1 })}`
}

describe("isPlanContentComplete — status-aware completion", () => {
  test("legacy plan without front-matter falls back to checkbox completion", () => {
    //#given plans with no front-matter fence
    //#when + then checkbox completion stands
    expect(isPlanContentComplete("# Done\n- [x] 1. Finished")).toBe(true)
    expect(isPlanContentComplete("# Open\n- [ ] 1. Work")).toBe(false)
  })
  test("front-matter completed + all boxes checked is complete", () => {
    //#given an authoritative completed status and checked boxes
    //#when + then it is complete
    expect(isPlanContentComplete(`${frontMatter("completed")}# Done\n- [x] 1. Finished`)).toBe(true)
  })
  test("front-matter in_progress + all boxes checked is not complete", () => {
    //#given checked boxes but a lagging status
    //#when + then the status gate rejects completion
    expect(isPlanContentComplete(`${frontMatter("in_progress")}# Lagging\n- [x] 1. Finished`)).toBe(
      false,
    )
  })
  test("front-matter completed + unchecked boxes is not complete", () => {
    //#given completed status but open boxes
    //#when + then the checkbox gate rejects completion
    expect(isPlanContentComplete(`${frontMatter("completed")}# Open\n- [ ] 1. Work`)).toBe(false)
  })
  test("malformed front-matter fence never completes", () => {
    //#given an unparseable front-matter block
    //#when + then the plan is not complete even with checked boxes
    expect(isPlanContentComplete("---\nstatus: [unterminated\n---\n- [x] 1. Finished")).toBe(false)
  })
  test("zero-task plan with completed status is not complete", () => {
    //#given no numbered tasks
    //#when + then triage-empty plans never complete
    expect(isPlanContentComplete(`${frontMatter("completed")}# Design doc\nProse only.`)).toBe(false)
  })
})

describe("isPlanFileComplete and status-gated callers", () => {
  let testDir: string

  function writePlan(name: string, content: string): string {
    const planPath = join(testDir, ".matrixx", "plans", name)
    writeFileSync(planPath, content)
    return planPath
  }

  function missionFor(planPath: string, planName: string): MissionState {
    return {
      active_plan: planPath,
      started_at: "2026-01-01T00:00:00Z",
      session_ids: ["ses-1"],
      plan_name: planName,
      mission_id: planName,
      mode: "full",
      stage: "execute",
      loop_counter: 0,
      stop_requested: false,
      updated_at: "2026-01-01T00:00:00Z",
    }
  }

  beforeEach(() => {
    testDir = join(tmpdir(), `plan-completion-status-${randomUUID()}`)
    mkdirSync(join(testDir, ".matrixx", "plans"), { recursive: true })
  })
  afterEach(() => {
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true, force: true })
    }
  })

  test("missing plan file is never complete", () => {
    //#given a path that does not exist
    //#when + then it reports not complete
    expect(isPlanFileComplete(join(testDir, ".matrixx", "plans", "missing.md"))).toBe(false)
  })
  test("rotateMissionIfComplete keeps a mission whose boxes are checked but status lags", () => {
    //#given an active mission pointing at a status-lagging all-checked plan
    const planPath = writePlan(
      "lagging.md",
      `${frontMatter("in_progress")}# Lagging\n- [x] 1. Finished`,
    )
    writeMissionState(testDir, missionFor(planPath, "lagging"))
    //#when rotation runs
    const result = rotateMissionIfComplete(testDir)
    //#then the mission is preserved (status gate blocks rotation)
    expect(result.rotated).toBe(false)
    expect(readMissionState(testDir)?.active_plan).toBe(planPath)
  })
  test("classifyPlans keeps a status-lagging all-checked plan out of completed", () => {
    //#given a status-lagging all-checked plan
    const planPath = writePlan(
      "lagging.md",
      `${frontMatter("in_progress")}# Lagging\n- [x] 1. Finished`,
    )
    //#when classified
    const result = classifyPlans([planPath], { staleAfterMs: 24 * 60 * 60 * 1000 })
    //#then it is not completed
    expect(result.completed).toEqual([])
    expect(result.actionable).toEqual([planPath])
  })
})
