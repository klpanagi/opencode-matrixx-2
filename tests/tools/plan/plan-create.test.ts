/// <reference types="bun-types" />

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MatrixxToolContext } from "../../../src/shared/tool/define-tool"
import {
  countPlanProgressFromContent,
  MAX_PLAN_FILE_BYTES,
  parseMetadataComment,
} from "../../../src/features/mission-state"
import { createPlanCreateTool } from "../../../src/tools/plan/plan-create"
import { buildConformantPlan } from "../../fixtures/plan-contract/conformant"

const TEST_ABORT = new AbortController()

function testContext(testDir: string): MatrixxToolContext {
  return {
    sessionID: "test-session-plan-create",
    messageID: "test-message-plan-create",
    agent: "test-agent",
    abort: TEST_ABORT.signal,
    directory: testDir,
    worktree: testDir,
    metadata: () => {},
    ask: async () => {},
  }
}

describe("plan_create validation + size cap", () => {
  let testDir: string

  beforeEach(() => {
    testDir = join(tmpdir(), `plan-create-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    mkdirSync(join(testDir, ".matrixx/plans"), { recursive: true })
  })

  afterEach(() => {
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true, force: true })
    }
  })

  test(`rejects content over the ${MAX_PLAN_FILE_BYTES}-byte cap with size_exceeded`, async () => {
    //#given content larger than the hard cap
    const content = `# T\n\n${"x".repeat(MAX_PLAN_FILE_BYTES + 100)}`
    const createTool = createPlanCreateTool()
    const planPath = join(testDir, ".matrixx/plans/probe.md")

    //#when create
    const res = JSON.parse(
      await createTool.execute({ filePath: ".matrixx/plans/probe.md", content }, testContext(testDir)),
    )

    //#then hard rejection with a split hint, and nothing persisted
    expect(res.error).toBe("size_exceeded")
    expect(res.message).toMatch(/split the plan/i)
    expect(typeof res.hint).toBe("string")
    expect(res.hint.length).toBeGreaterThan(0)
    expect(existsSync(planPath)).toBe(false)
  })

  test("counts the appended metadata comment so it never persists a plan plan_read would reject", async () => {
    //#given content just under the cap in chars whose stored form plus metadata exceeds it in bytes
    const content = "x".repeat(MAX_PLAN_FILE_BYTES - 50)
    const createTool = createPlanCreateTool()
    const planPath = join(testDir, ".matrixx/plans/boundary-plan.md")

    //#when create
    const res = JSON.parse(
      await createTool.execute({ filePath: ".matrixx/plans/boundary-plan.md", content }, testContext(testDir)),
    )

    //#then the byte cap accounts for the metadata comment and nothing is persisted
    expect(res.error).toBe("size_exceeded")
    expect(existsSync(planPath)).toBe(false)
  })

  test("keeps a successfully created plan within the byte cap (readable by plan_read)", async () => {
    //#given content comfortably under the cap
    const content = buildConformantPlan({
      sectionBodies: { Context: "y".repeat(MAX_PLAN_FILE_BYTES - 4000) },
    })
    const createTool = createPlanCreateTool()
    const planPath = join(testDir, ".matrixx/plans/roundtrip-plan.md")

    //#when create
    const res = JSON.parse(
      await createTool.execute({ filePath: ".matrixx/plans/roundtrip-plan.md", content }, testContext(testDir)),
    )

    //#then it succeeds and the stored bytes stay within the cap plan_read enforces
    expect(res.success).toBe(true)
    expect(statSync(planPath).size).toBeLessThanOrEqual(MAX_PLAN_FILE_BYTES)
  })

  test("stores SSOT progress metadata (numbered-only, indented boxes ignored)", async () => {
    //#given a plan whose indented box would diverge from the SSOT numbered-only count
    const content = buildConformantPlan({
      title: "# Contract Plan",
      tasks: ["First task", "Second task", "Third task"],
    })
      .replace("- [ ] 1. First task", "- [x] 1. First task")
      .replace("- [ ] 3. Third task", "- [ ] 3. Third task\n  - [x] 3.1 nested box must not count")
    const expected = countPlanProgressFromContent(content)
    const createTool = createPlanCreateTool()

    //#when create
    const res = JSON.parse(
      await createTool.execute({ filePath: ".matrixx/plans/contract-plan.md", content }, testContext(testDir)),
    )

    //#then success and the stored metadata equals the SSOT
    expect(res.error).toBeUndefined()
    expect(res.success).toBe(true)
    const stored = parseMetadataComment(
      readFileSync(join(testDir, ".matrixx/plans/contract-plan.md"), "utf-8"),
    )
    expect(stored).toBeTruthy()
    expect(stored?.todoTotal).toBe(expected.total)
    expect(stored?.todoCompleted).toBe(expected.completed)
    expect(stored?.todoTotal).toBe(3)
    expect(stored?.todoCompleted).toBe(1)
  })

  test("drifted content rejects with plan_contract_violation and writes nothing", async () => {
    //#given a minimal plan missing the canonical sections
    const content = "# Drifted\n\n- [ ] 1. Something\n"
    const createTool = createPlanCreateTool()

    //#when create
    const res = JSON.parse(
      await createTool.execute({ filePath: ".matrixx/plans/drifted-plan.md", content }, testContext(testDir)),
    )

    //#then the strict contract rejects it with structured errors and nothing persists
    expect(res.success).toBeUndefined()
    expect(res.error).toBe("plan_contract_violation")
    expect(typeof res.message).toBe("string")
    expect(Array.isArray(res.errors)).toBe(true)
    expect(res.errors.length).toBeGreaterThan(0)
    expect(existsSync(join(testDir, ".matrixx/plans/drifted-plan.md"))).toBe(false)
  })

  test("missing Review Focus rejects with plan_contract_violation and writes nothing", async () => {
    //#given conformant content with the Review Focus section removed
    const content = buildConformantPlan().replace("## Review Focus\n\nBody content.\n\n", "")
    const createTool = createPlanCreateTool()

    //#when create
    const res = JSON.parse(
      await createTool.execute({ filePath: ".matrixx/plans/no-review-plan.md", content }, testContext(testDir)),
    )

    //#then the violation names Review Focus and nothing is written
    expect(res.error).toBe("plan_contract_violation")
    expect(res.errors.some((e: { message: string }) => e.message.includes("Review Focus"))).toBe(true)
    expect(existsSync(join(testDir, ".matrixx/plans/no-review-plan.md"))).toBe(false)
  })

  test("grandfathered content lacking front-matter is not rejected", async () => {
    //#given legacy plan content with no YAML front-matter
    const content = buildConformantPlan({ title: "# Legacy" })
    const createTool = createPlanCreateTool()

    //#when create
    const res = JSON.parse(
      await createTool.execute({ filePath: ".matrixx/plans/legacy-plan.md", content }, testContext(testDir)),
    )

    //#then accepted without hard failure
    expect(res.success).toBe(true)
    expect(res.error).toBeUndefined()
  })
})

describe("plan_create start commit", () => {
  test("records gitHead sha from the repository HEAD", async () => {
    //#given a temporary git repository with one commit
    const repo = join(tmpdir(), `plan-create-git-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    mkdirSync(join(repo, ".matrixx/plans"), { recursive: true })
    Bun.spawnSync(["git", "init", "-q"], { cwd: repo })
    Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", "commit", "--allow-empty", "-m", "init"], {
      cwd: repo,
    })
    const sha = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd: repo }).stdout.toString().trim()
    try {
      const createTool = createPlanCreateTool()
      //#when the plan is created
      const res = JSON.parse(
        await createTool.execute(
          { filePath: ".matrixx/plans/git-plan.md", content: buildConformantPlan() },
          testContext(repo),
        ),
      )
      //#then the metadata records the start commit sha
      expect(res.success).toBe(true)
      const stored = parseMetadataComment(
        readFileSync(join(repo, ".matrixx/plans/git-plan.md"), "utf-8"),
      )
      expect(stored?.gitHead?.sha).toBe(sha)
    } finally {
      rmSync(repo, { recursive: true, force: true })
    }
  })
})
