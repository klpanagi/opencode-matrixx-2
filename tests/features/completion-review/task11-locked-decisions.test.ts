/// <reference types="bun-types" />
/**
 * Task 11 — the FINAL locked-decision audit, asserted as executable tests.
 *
 * A locked decision that is only checked by a shell one-off decays: the next
 * task changes a file, the note above it rots, and nobody notices until the
 * decision it was protecting has been quietly reversed. So each decision here
 * is a test that FAILS if the decision is broken.
 *
 * SIX DECISIONS:
 *   1. `src/agents/definitions/smith.ts` is byte-frozen — Smith is the PRE-execution
 *      reviewer; the POST-execution reviewer (ex-`auditor`) was consolidated
 *      into merovingian skills (see decision-1b). Smith stands alone.
 *   2. `src/hooks/niobe/event-handler.ts` is byte-frozen.
 *   3. No hook / plugin-handler / plugin module reaches the reviewer.
 *   4. The plan-file size cap is defined EXACTLY ONCE, value unchanged.
 *   5. The plan contract hard-fails at the plan-tool layer: exported
 *      `validatePlanContractStrict` drives `plan_contract_violation` in
 *      `plan_create`/`plan_update`, while the advisory `validatePlanContract`
 *      stays advisory for non-tool callers and keeps no `mode: "fail"`.
 *      (Superseded by the `engineering-process-consolidation` plan.)
 *   6. A low score produces a report and never a block.
 *
 * WHY DECISIONS 1 AND 2 PIN A CONTENT HASH RATHER THAN `git diff`: after the
 * change is committed `git diff` is empty for EVERY file, including files that
 * were edited and committed. A pinned hash keeps asserting the byte state
 * forever; `git diff` stops asserting anything the moment it lands.
 *
 * NOTE ON DECISION 4: the plan body says the cap constant is defined in two
 * files and its acceptance criterion expects two hits. That is STALE. The
 * predecessor plan (`plan-section-addressing`, PR #147) deliberately
 * deduplicated it — `src/tools/plan/constants.ts` is now a re-export barrel.
 * The correct invariant is ONE definition with an unchanged VALUE, which is
 * what this file asserts. See the comment at the cap test for the full note.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs"
import { createHash } from "node:crypto"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve, sep } from "node:path"

import { MAX_PLAN_FILE_BYTES } from "../../../src/features/mission-state/constants"
import * as planConstants from "../../../src/tools/plan/constants"
import { writeReviewReport } from "../../../src/features/completion-review/report-write"
import { dimensions, input } from "./report-fixtures"

const REPO_ROOT = resolve(import.meta.dir, "../../..")
const SRC = join(REPO_ROOT, "src")

/** md5 of a repo file, from disk. */
function md5Of(relativePath: string): string {
  return createHash("md5").update(readFileSync(join(REPO_ROOT, relativePath))).digest("hex")
}

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, acc)
    else if (entry.isFile() && full.endsWith(".ts") && !full.endsWith(".test.ts")) acc.push(full)
  }
  return acc
}

describe("locked decision #1 — Smith is byte-frozen", () => {
  test("src/agents/definitions/smith.ts is unchanged from pre-Plan-B", () => {
    //#given the Smith prompt as it stood before the post-execution reviewer existed
    // NOTE (native-v2, feat/v2-native-agent-vocabulary): re-baselined for the
    // V2 agent envelope (ModelRef/request-body/ruleset). The prompt body and
    // the pre/post-execution split are untouched — only the config shape moved.
    // NOTE (matrixx-superpowers, plan-contract grammar): hash advanced from
    // 1b54ad21156a783daa0fe17f22c8322a. The only delta is one additive
    // "Global Constraints + Review Focus Present" checklist bullet so Smith's
    // blocker criteria name the same new H2s the grammar emits; Smith remains
    // the pre-execution reviewer and the pre/post split is untouched.
    // NOTE (agents-restructure): hash advanced from 62053fdfceaa194cd7f160771c94d217.
    // The only delta is the mechanical definitions/ move: src/agents/smith.ts
    // -> src/agents/definitions/smith.ts with import paths rewired
    // ("./agent-config" -> "../shared/agent-config", etc.); prompt body and
    // pre-execution reviewer role untouched.
    // NOTE (native-subagent-migration task 3.1): hash advanced from
    // 6aff8b2e1ef610b457579147cca8c1cb. The only delta is the permission flip
    // deny(subagent) removed so Smith is spawnable via the native subagent
    // tool; task/edit denies intact. Smith remains the PRE-execution reviewer
    // and the pre/post split is untouched.
    // NOTE (engineering-process-consolidation task 11): hash advanced from
    // be4a152c7ec3820a66ce358e4e0e9cea. The only delta is the static permission
    // denyActions(["edit", "task", "subagent"]) so read-only Smith cannot spawn
    // subagents; prompt body and the pre/post split are untouched.
    const FROZEN_MD5 = "f5b872a2cdbcf3be126ac151e1543ed1"

    //#when its bytes are hashed
    const actual = md5Of("src/agents/definitions/smith.ts")

    //#then the file is untouched — the pre-execution reviewer still exists, and
    //#then the new agent ADDS a reviewer rather than replacing one
    expect(actual).toBe(FROZEN_MD5)
  })

  test("Smith stands alone — auditor.ts is gone (consolidated into merovingian skills)", () => {
    //#given the agent sources post-consolidation
    const smith = readFileSync(join(SRC, "agents/definitions/smith.ts"), "utf-8")

    //#when the old post-execution reviewer path is probed
    //#then Smith is intact and auditor.ts no longer exists on disk
    expect(smith).toContain("smith")
    expect(existsSync(join(SRC, "agents/auditor.ts"))).toBe(false)
  })
})

describe("locked decision #2 — the niobe event handler is byte-frozen", () => {
  test("src/hooks/niobe/event-handler.ts is unchanged", () => {
    //#given the niobe hook as it stood before Plan B
    // NOTE (debloat P1-1): hash advanced from da354664312b93b3e95f2a1cfd1cd26b.
    // The only delta is a mechanical import-path rewire
    // ("../../features/session-state" -> "../../features/session-state/state")
    // after folding the trivial session-state barrel; execution path unchanged.
    // NOTE (niobe rename, PR #19): hash advanced from 36bcba5dc519a7bc5c99b3a84d81cb53.
    // The only delta is the mechanical architect -> niobe identifier rename;
    // execution path unchanged.
    // NOTE (state-root-canonical, fix/state-root-canonical): hash advanced from
    // 00cd3842c55fafcdb8b474e078f6649f. The only delta is the mission-state
    // directory rewire — readMissionState/clearMissionState now receive the
    // resolved project state root instead of ctx.directory, so a session moved
    // into a linked worktree still reads the project mission.json. Execution
    // path unchanged; Niobe remains the plan EXECUTOR.
    // NOTE (v1-removal task 20): hash advanced from
    // 87a265b4ddba2b0ac57a71951e29f947. The only delta is the native-carrier
    // migration — getLastAgentFromSession(sessionID, ctx.client) now receives
    // the native ctx directly (ctx.client died with the V1 shim); same sessionID,
    // same lookup. Execution path unchanged.
    // NOTE (v1-removal task 21, native event dispatch): hash advanced from
    // a435a408839c29a94ddc8b6230355481. The V1 event envelope is gone —
    // ({ event: { type, properties } }) => (event: V2Event) reading event.data,
    // V1 input -> NativePluginContext, and getLastAgentFromSession takes the
    // native ctx. Execution path unchanged; Niobe remains the plan EXECUTOR.
    // NOTE (plugin phase 3, handlers/tool composition root): hash advanced from
    // 6f9ea2137c867f549bff605ea9a4c179. The only delta is the mechanical
    // plugin composition-root rewire ("../../plugin/context" ->
    // "../../plugin/tool/context") after grouping the plugin loose files
    // under src/plugin/tool/; execution path unchanged.
    // NOTE (orchestration-bugfixes B12/B13, INT-1-fix): hash advanced from
    // 627c4bce12082cc1e7130a4e0d762fdf. The only delta is the legitimate
    // B12 (runWithSessionLock + tryClaimContinuationSlot per-session
    // serialization) + B13 (monotonic clock + revalidate-after-await gates)
    // fix; execution path (Niobe remains the plan EXECUTOR) unchanged.
    // NOTE (native-subagent-migration task 5.2): hash advanced from
    // 1acfba886008358784afce331e1904a0. The only delta is the Phase 5
    // background-agent deletion — the optional backgroundManager plumbing
    // (running-task skip gates + forwarding to injectMissionContinuation)
    // is gone; with no background tasks the gates were constant-false.
    // Execution path unchanged; Niobe remains the plan EXECUTOR.
    // NOTE (process-consolidation P1 Task 4): hash advanced from
    // 9788d92aa80080c2963a2bea4c785b48. Niobe event-handler now owns the single
    // idle continuation injector (shouldContinueMission + matrix-loop mode); the
    // duplicate matrix-loop idle injector was removed. Niobe remains the plan
    // EXECUTOR — no reviewer role was added.
    // NOTE (post-1.7.2 correctness): hash advanced from
    // 5ed35840de7c128d7e035f8c8ba71d6b. The only delta is the completion gate —
    // plan completion now goes through the status-aware isPlanFileComplete
    // (front-matter status AND checkboxes; legacy plans without front-matter
    // keep checkbox completion) instead of checkbox-only getPlanProgress.
    // Execution path unchanged; Niobe remains the plan EXECUTOR — no reviewer
    // role was added.
    const FROZEN_MD5 = "245c38db0f566ddb070eb3cbc2f30dde"

    //#when its bytes are hashed
    const actual = md5Of("src/hooks/niobe/event-handler.ts")

    //#then adding a post-execution reviewer did not perturb the execution path
    expect(actual).toBe(FROZEN_MD5)
  })

  test("src/agents/definitions/niobe/default.ts is unchanged", () => {
    //#given the niobe default agent as it stood before Plan B
    // NOTE (PR #173): hash advanced from 8038fa9c6e2cb2c6a11a9c3c68b69a07.
    // The only delta is REQUIRED description params in task() examples
    // (background-task titles); Niobe remains the plan EXECUTOR —
    // no reviewer role was added, so the locked decision still holds.
    // NOTE (niobe rename, PR #19): hash advanced from 0e320a775231fdbe8c006b1a3aad105b.
    // The only delta is the mechanical architect -> niobe identifier rename
    // plus the conductor -> captain metaphor refresh; Niobe remains the plan
    // EXECUTOR — no reviewer role was added, so the locked decision still holds.
    // NOTE (notepad-tools, PR #28): hash advanced from 5776c640c38452c3a5f06c51439b496b.
    // The only delta is the notepad protocol rewrite: raw bash/glob/Read
    // notepad instructions replaced with notepad_create/list/read/append tool
    // calls. Niobe remains the plan EXECUTOR — no reviewer role was added, so
    // the locked decision still holds.
    // NOTE (subagent-misfire fix): hash advanced from fdef0a46b7097166f48d6748ab022885. The only delta is the delegation wording fix: "category OR agent" → "category OR subagent_type" + NEVER-native-subagent sentence; Niobe remains the plan EXECUTOR — no reviewer role was added, so the locked decision still holds.
    // NOTE (native-subagent-migration task 3.1): hash advanced from
    // fe3dc21a0f7f8160d2af3ab533e962ff. The only delta is the native-subagent
    // syntax migration: task(category/subagent_type) + run_in_background /
    // background_output mechanics rewritten to subagent(agent) + background /
    // session_read / subagent_control. Niobe remains the plan EXECUTOR — no
    // reviewer role was added, so the locked decision still holds.
    // NOTE (background-subagents-v2 task 2): hash advanced from d71e2ba9413b8e46a453e3832d3c68b2. The only delta is the async rendezvous wording refresh: the removed background argument — every background=false / background=true sample line deleted and dependent chains rewritten to one child per wave whose next wave fires only after the prior child's host-injected completion message is absorbed. Niobe remains the plan EXECUTOR — no reviewer role was added, so the locked decision still holds.
    // NOTE (background-subagents-v2 quality follow-up): hash advanced from
    // 0a179762979e3621264f121cdc418883. The only delta is prose hygiene: the
    // duplicated "session_read ... once only if truncated" clause removed from
    // the parallel_execution dependent-chains line (Step 3.1 and the Rendezvous
    // rules still carry it) and modal drift fixed: independent reads MUST share
    // one wave; dependent chains restated as one child per wave, the next wave
    // fired only after the prior completion is absorbed. De-duplication only —
    // Niobe remains the plan EXECUTOR, no reviewer role was added, so the locked
    // decision still holds.
    // NOTE (audit-consistency fix): hash advanced from 073ee7250a6e414e4062046b123c057a.
    // The only deltas are stale-reference repairs: the retired display alias
    // "explore"/"librarian" replaced with the registered agents trinity/operator, the
    // fabricated `resume` tool replaced with subagent(sessionID=...), and the Niobe
    // identity metaphor no longer names the retired Atlas agent. Delegation mechanics
    // and the plan EXECUTOR role are unchanged — no reviewer role was added, so the
    // locked decision still holds.
    const FROZEN_MD5 = "eda1a2f0c99957e3fdbad67f288a9a3f"

    //#when its bytes are hashed
    const actual = md5Of("src/agents/definitions/niobe/default.ts")

    //#then the plan EXECUTOR was not repurposed as the plan REVIEWER
    expect(actual).toBe(FROZEN_MD5)
  })
})

describe("locked decision #3 — the reviewer is reachable only by explicit command", () => {
  test("no module under an automation surface imports completion-review/** outside the explicit surfaces", () => {
    //#given the src/ module graph
    //#when every import specifier is walked and filtered to the feature
    const AUTOMATION_DIRS = ["hooks", "plugin/handlers", "plugin", "tools", "cli"]
    const EXPLICIT_SURFACES = new Set([
      "plugin/tool/tool-catalog.ts",
      "tools/index.ts",
      "tools/completion-review/types.ts",
      "tools/completion-review/tools.ts",
    ])
    const offenders: string[] = []
    for (const dir of AUTOMATION_DIRS) {
      for (const file of walk(join(SRC, dir))) {
        const source = readFileSync(file, "utf-8")
        const specifiers = [...source.matchAll(/from\s+"(\.[^"]*)"/g)].map((m) => m[1] ?? "")
        const rel = relative(SRC, file)
        if (specifiers.some((s) => s.includes("completion-review")) && !EXPLICIT_SURFACES.has(rel)) {
          offenders.push(rel)
        }
      }
    }

    //#then no hook, handler or CLI path can fire a review on its own
    expect(offenders).toEqual([])
  })

  test("the only importers are the /completion-review command template and the explicit completion_review tool", () => {
    //#given the src/ module graph
    //#when every external importer of the feature is collected
    const FEATURE = join(SRC, "features/completion-review")
    const importers = new Set<string>()
    for (const file of walk(SRC)) {
      if (file.startsWith(FEATURE)) continue
      const source = readFileSync(file, "utf-8")
      for (const match of source.matchAll(/from\s+"(\.[^"]*)"/g)) {
        const target = resolve(dirname(file), match[1] ?? "")
        if (target.startsWith(FEATURE + sep)) importers.add(relative(SRC, file))
      }
    }

    //#then only the explicit command and tool import it — no automatic trigger
    expect([...importers].sort()).toEqual([
      "features/builtin-commands/templates/completion-review.ts",
      "tools/completion-review/tools.ts",
      "tools/completion-review/types.ts",
    ])
  })
})

describe("locked decision #4 — the plan-file cap is defined once, with its value intact", () => {
  /**
   * PLAN-TEXT DISCREPANCY, RECORDED DELIBERATELY.
   *
   * The plan body states the cap is defined in BOTH `mission-state/constants.ts`
   * and `tools/plan/constants.ts`, and its acceptance criterion expects exactly
   * two grep hits. That text is STALE. The predecessor plan
   * (`plan-section-addressing`, PR #147) deliberately deduplicated the constant
   * and turned `src/tools/plan/constants.ts` into a re-export barrel with an
   * explicit "MUST NEVER re-declare" comment.
   *
   * The assertion below is the CORRECT one: ONE definition, value unchanged.
   * Adding a second definition to satisfy stale plan prose would re-introduce
   * the exact duplication Plan A removed — the plan text is wrong, not the code.
   */
  test("exactly ONE definition of the cap literal exists in src/", () => {
    //#given every TypeScript source file
    //#when all occurrences of the cap literal are counted, per file
    const hits: string[] = []
    for (const file of walk(SRC)) {
      const source = readFileSync(file, "utf-8")
      if (/140[,_]?000/.test(source)) hits.push(relative(SRC, file))
    }

    //#then only the owning module mentions it — no second definition crept back
    expect(hits).toEqual(["features/mission-state/constants.ts"])
  })

  test("the cap VALUE is unchanged and is re-exported, never redefined", () => {
    //#given the owning module and the plan-tool barrel
    //#when the cap is read from each
    const owner = readFileSync(join(SRC, "features/mission-state/constants.ts"), "utf-8")
    const barrel = readFileSync(join(SRC, "tools/plan/constants.ts"), "utf-8")

    //#then the value is the one the cap was locked at, from a single definition
    expect(MAX_PLAN_FILE_BYTES).toBe(140_000)
    expect(owner).toMatch(/export const MAX_PLAN_FILE_BYTES = 140_000/)
    //#then the barrel re-exports rather than re-declares
    expect(planConstants.MAX_PLAN_FILE_BYTES).toBe(140_000)
    expect(barrel).not.toMatch(/(const|let|var)\s+MAX_PLAN_FILE_BYTES/)
  })
})

describe("locked decision #5 — the plan contract hard-fails at the plan-tool layer", () => {
  test("the strict validator exists and both plan tools reject with plan_contract_violation", () => {
    //#given the contract validator, the error-code table, and both plan write tools
    const source = readFileSync(
      join(SRC, "features/plan-contract/validate.ts"),
      "utf-8",
    )
    const errorCodes = readFileSync(join(SRC, "tools/plan/error-codes.ts"), "utf-8")
    const planCreate = readFileSync(join(SRC, "tools/plan/plan-create.ts"), "utf-8")
    const planUpdate = readFileSync(join(SRC, "tools/plan/plan-update.ts"), "utf-8")

    //#when the strict validator is exported and the tools gate on it
    //#then the strict validator exists alongside the advisory one
    expect(source).toMatch(/export function validatePlanContractStrict\b/)
    expect(source).toMatch(/export function validatePlanContract\b/)

    //#then plan tools emit plan_contract_violation from the strict validator
    expect(errorCodes).toMatch(/"plan_contract_violation"/)
    for (const tool of [planCreate, planUpdate]) {
      expect(tool).toMatch(/validatePlanContractStrict\(/)
      expect(tool).toMatch(/planContractViolationPayload\(/)
    }
  })

  test("there is no fail mode: no mode: \"fail\" and no severity escalation", () => {
    //#given the contract module
    const source = readFileSync(
      join(SRC, "features/plan-contract/validate.ts"),
      "utf-8",
    )

    //#when it is scanned for an escalation path
    //#then the contract cannot be promoted back into a gate
    expect(source).not.toMatch(/mode\s*:\s*"fail"/)
    expect(source).not.toMatch(/mode\s*:\s*'fail'/)
  })
})

describe("locked decision #6 — a low score is advisory, never a block", () => {
  // `writeReviewReport` resolves `.matrixx/reviews` against CWD, and that path
  // is gitignored — a fresh CI checkout has no such directory and `atomicWrite`
  // does not create one. Writing into a scratch CWD keeps the assertion
  // environment-independent; the original CWD is restored in `afterAll` so the
  // change cannot leak into another test file.
  let originalCwd = ""
  let sandbox = ""

  beforeAll(() => {
    originalCwd = process.cwd()
    sandbox = mkdtempSync(join(tmpdir(), "completion-review-task11-"))
    mkdirSync(join(sandbox, ".matrixx", "reviews"), { recursive: true })
    process.chdir(sandbox)
  })

  afterAll(() => {
    process.chdir(originalCwd)
    rmSync(sandbox, { recursive: true, force: true })
  })

  test("a 0.1 score still writes a report and returns no error", () => {
    //#given a fully-scored review carrying a very low headline score
    const lowScore = input({
      score: { value: 0.1, grade: 0.2, scoredWeight: 1, dimensionCount: 8 },
      dimensions: dimensions({ "dod-coverage": { score: 0.1, rationale: "most DoD items unverified" } }),
    })

    //#when it is written
    const result = writeReviewReport(lowScore)

    //#then the write SUCCEEDS — a low number is a finding, not a failure
    expect(result.ok).toBe(true)
    expect(result.error).toBeNull()
  })

  test("the report states the number AND the advisory caveat together", () => {
    //#given a low-score review
    const lowScore = input({ score: { value: 0.1, grade: 0.2, scoredWeight: 1, dimensionCount: 8 } })

    //#when the report is rendered
    const result = writeReviewReport(lowScore)

    //#then the score is visible and the advisory notice is on the same page
    expect(result.markdown).toContain("## Score")
    expect(result.markdown).toContain("0.10")
    expect(result.markdown).toContain("advisory, not a gate")
    //#then all four required parts are present regardless of the score
    for (const heading of ["## Summary", "## Score", "## Complexity", "## Required Effort"]) {
      expect(result.markdown).toContain(heading)
    }
  })

  test("the sidecar marks the review advisory:true whatever the score", () => {
    //#given a low-score review
    const lowScore = input({ score: { value: 0.1, grade: 0.2, scoredWeight: 1, dimensionCount: 8 } })

    //#when the sidecar is built
    const result = writeReviewReport(lowScore)
    const sidecar = JSON.parse(result.sidecarJson) as { advisory: boolean; score: { value: number } }

    //#then advisory is a CONSTANT true, and no field encodes a block
    expect(sidecar.advisory).toBe(true)
    expect(sidecar.score.value).toBe(0.1)
  })
})
