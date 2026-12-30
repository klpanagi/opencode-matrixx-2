import {
  GATE_IDS,
  MODE_REGISTRY,
  PROCESS_STAGES,
  type ProcessStage,
} from "../../../features/process-contract"
import type { BuiltinSkill } from "../../loader/types"

const SOFTWARE_DEV_SKILL_NAME = "software-dev"

const SOFTWARE_DEV_SKILL_DESCRIPTION =
  "Use when building new features, implementing significant changes, or running a structured development workflow — coordinates the 7-stage software ladder (intake → plan → execute → verify → review → secure → ship) with gates and exit criteria. Related: tdd-enforcer, quality-gate, review-work."

const STAGE_GATES: Record<ProcessStage, string> = {
  intake: "—",
  plan: "seraph · smith · plan-contract",
  execute: "tdd",
  verify: "definition-of-done",
  review: "review-panel",
  secure: "security",
  ship: "worktree-ship",
}

const STAGE_EXITS: Record<ProcessStage, string> = {
  intake: "Request scoped; mode resolved from MODE_REGISTRY",
  plan: "Plan contract complete; Seraph + Smith consulted; plan_create written",
  execute: "Tests written first; code implemented in a worktree; TDD cycle green",
  verify: "Definition of Done met: bun run test + lsp_diagnostics clean",
  review: "6-agent review-work panel reports All 6 reviewers PASS",
  secure: "sentinel security-audit reports no CRITICAL/HIGH findings",
  ship: "env-detect, merge-verify, cleanup, PR targeting dev, merge commit ONLY",
}

const STAGE_GATE_LIST = GATE_IDS.map((gate) => `\`${gate}\``).join(" · ")

const LADDER_ROWS = PROCESS_STAGES.map(
  (stage, index) =>
    `| ${index + 1} | ${stage} | ${STAGE_GATES[stage]} | ${STAGE_EXITS[stage]} |`
).join("\n")

const MODE_ROWS = Object.values(MODE_REGISTRY)
  .map((mode) => {
    const overrides =
      mode.gateOverrides.length === 0
        ? "—"
        : mode.gateOverrides
            .map((override) => {
              const condition = "unless" in override && override.unless ? ` (${override.unless})` : ""
              return `${override.gate}:${override.action}${condition}`
            })
            .join(", ")
    return `| \`${mode.id}\` | ${mode.stages.join(" → ")} | ${overrides} | ${mode.entryArtifact} | ${mode.exitArtifact} |`
  })
  .join("\n")

const STAGE_DETAILS_BY_STAGE: Record<ProcessStage, string> = {
  intake: `Scope the request and resolve the process mode from MODE_REGISTRY (table below). Record the mode, its entry artifact, and any design-intent-preservation constraints before any code is written. A mode's gate overrides are the only sanctioned skips — never invent a shorter ladder.`,

  plan: `Plan gates are mandatory: Seraph always, plan_create always, Smith always.

1. **Seraph always** — fire the pre-planning consult before writing the plan:
   \`\`\`
   subagent(agent="seraph", load_skills=[], description="Pre-planning consult", prompt="Analyze hidden intent and ambiguities for: {REQUEST}")
   \`\`\`
2. **plan_create** — write the plan through the plan tool (the plan-tool contract is a hard-fail; never hand-write a plan file).
3. **Smith always** — fire the Smith review on the created plan and absorb its completion message before execute:
   \`\`\`
   subagent(agent="smith", load_skills=[], description="Review plan", prompt="Review the plan contract for: {PLAN_PATH}")
   \`\`\`

**Exit criteria:**
- [ ] Mode resolved and recorded from MODE_REGISTRY
- [ ] Seraph pre-planning consult absorbed
- [ ] plan_create plan written with Consumes/Produces interfaces
- [ ] Smith review absorbed; blocking issues resolved`,

  execute: `**Worktree-first** — create an isolated worktree and run execute + verify there (see WORKTREE-FIRST below). **TDD (tdd-enforcer)** — for each file in dependency order, follow the canonical tdd-enforcer cycle (tdd-enforcer is the single vocabulary owner; test first, then minimum code, then the remaining tdd-enforcer stages).

\`\`\`
subagent(
  agent="mouse-source",
  load_skills=["git-master", "tdd-enforcer"],
  description="Implement {FEATURE}",
  prompt="Implement from plan:\\n{PLAN}\\n\\nFile: {PATH}\\n\\nFollow tdd-enforcer: canonical TDD cycle (test first, minimum code, then tdd-enforcer's remaining stages). Tests live under tests/** mirroring src/**; never in src/.")
\`\`\`

**Exit criteria:**
- [ ] Tests written BEFORE implementation (tdd-enforcer canonical cycle complete)
- [ ] All code implemented in the worktree
- [ ] \`bun run test\` — 0 failures`,

  verify: `Run the Definition of Done: \`bun run test\` (full suite) and \`lsp_diagnostics\` clean on changed files.

\`\`\`bash
bun run test   # full CI: lint + typecheck + isolated tests + build
\`\`\`

Report evidence for each check:
- Lint (Biome) — 0 issues
- Typecheck (\`tsc --noEmit\`) — 0 errors
- Isolated tests — N passed, 0 failed
- Build (ESM + declarations) — success
- \`lsp_diagnostics\` — 0 errors on changed files

If ANY check fails → fix → re-run ALL checks.

**Exit criteria:**
- [ ] DoD met: \`bun run test\` green
- [ ] \`lsp_diagnostics\` clean on every changed file`,

  review: `The review stage is the \`review-work\` panel ONLY: the 6-agent review panel, with no per-task review gate. Launch all 6 seats in ONE turn, then absorb all six completion messages — barrier = 6 launched == 6 absorbed; only then write the verdict.

\`\`\`
subagent(agent="merovingian", ...)   # 1 Goal Verifier
subagent(agent="mouse-the-one", ...) # 2 QA Executor
subagent(agent="merovingian", ...)   # 3 Code Reviewer
subagent(agent="sentinel", ...)      # 4 Security Auditor (security-core, security-api, security-sast)
subagent(agent="mouse-the-one", ...) # 5 Context Miner
subagent(agent="mouse-the-one", ...) # 6 AI Slop Detector
\`\`\`

Seats #1 and #3 are merovingian; \`mouse-the-one\` carries a \`subagent: false\` restriction so the orchestrator launches all six itself. No separate reviewer is added per task — the panel runs once at this stage.

**Exit criteria:**
- [ ] All 6 reviewers PASS (6-agent panel)
- [ ] No CRITICAL/MAJOR blocking issues`,

  secure: `Fire the \`sentinel\` security-audit (skipped only when the active mode marks \`security\` skip-unless and the change is not security-related).

\`\`\`
subagent(
  agent="sentinel",
  load_skills=["security-core", "security-sast", "security-api", "security-dependencies"],
  description="Security audit",
  prompt="Security audit on:\\n{CHANGED_FILES}\\n\\nDiff:\\n{DIFF}\\n\\nCheck: input validation, auth, secrets, injection, dependencies.")
\`\`\`

**Exit criteria:**
- [ ] No CRITICAL findings
- [ ] No HIGH findings`,

  ship: `Fire the shipper for atomic commits, then ship from the worktree.

\`\`\`
subagent(
  agent="mouse-bullet-time",
  load_skills=["git-master", "tdd-enforcer"],
  description="Create commits and PR",
  prompt="Create atomic commits for implementation.\\n\\nFiles: {CHANGED_FILES}\\n\\nFollow git-master conventions. Target dev branch.")
\`\`\`

- env-detect: detect worktree vs in-place via \`worktree_list\` directory match (\`git worktree list\` CLI-fallback only)
- merge-verify: checks green before merge — lint + typecheck + test + build pass
- cleanup: remove the worktree after merge via \`worktree_remove({ directory: <absolute> })\`
- PR targeting dev — dev, never master
- Merge commit ONLY — never squash (squash merge is disabled at repo level)

**Exit criteria:**
- [ ] env-detect: worktree vs in-place recorded
- [ ] merge-verify: checks green before merge
- [ ] PR targeting dev (dev, never master)
- [ ] Merge commit ONLY — never squash
- [ ] cleanup: worktree removed after merge
- [ ] CI passes`,
}

const STAGE_DETAILS = PROCESS_STAGES.map(
  (stage, index) => `### Stage ${index + 1} — ${stage}\n\n${STAGE_DETAILS_BY_STAGE[stage]}`
).join("\n\n---\n\n")

export const softwareDevSkill: BuiltinSkill = {
  name: SOFTWARE_DEV_SKILL_NAME,
  description: SOFTWARE_DEV_SKILL_DESCRIPTION,
  template: `# Software Development Pipeline — 7-Stage Ladder

## OVERVIEW

One 7-stage software development ladder drives every workflow: intake → plan → execute → verify → review → secure → ship. The stage order, gates, and modes come from the process contract (PROCESS_STAGES, GATE_IDS, MODE_REGISTRY) — there is no second phase list.

**Use this skill for:**
- New features (3+ files)
- Significant refactors
- Any work benefiting from structured development

**Do NOT use for:**
- Trivial fixes (1-2 lines)
- Documentation-only changes
- Exploration tasks

Canonical gates: ${STAGE_GATE_LIST}.

---

## STAGE LADDER

| # | Stage | Gate(s) | Exit Criteria |
|---|-------|---------|---------------|
${LADDER_ROWS}

---

## MODES

Every workflow resolves to one mode in MODE_REGISTRY; a mode selects its stages and the only sanctioned gate overrides.

| Mode | Stages | Gate Overrides | Entry Artifact | Exit Artifact |
|------|--------|----------------|----------------|---------------|
${MODE_ROWS}

---

## STAGE DETAILS

${STAGE_DETAILS}

---

## TASK INTERFACES

Every task declares its interface contract with two labels: Consumes and Produces.

Declare Consumes before Produces, in dependency order.

- **Consumes**: upstream inputs this task needs (files, APIs, types, decisions, prior task outputs). List each input with its source task.
- **Produces**: downstream outputs this task hands off (files, APIs, contracts, evidence). List each output with its consumer task.

Declare interfaces in dependency order — Consumes before Produces:

\`\`\`
Task 2 interface contract:
  Consumes: Task 1 → src/auth/schema.ts:LoginSchema (request shape)
  Produces: Task 3 ← src/auth/login.ts:login() (JWT session token)
\`\`\`

**Exit criteria:**
- [ ] Every task lists Consumes (inputs + source task)
- [ ] Every task lists Produces (outputs + consumer task)
- [ ] No task Produces what no downstream task Consumes

## RULINGS NOT STALLS

When blocked, record a ruling in the task/plan notes and proceed — never stall silently. Each stop condition below names the ruling to record and the proceed action:

- Stop condition 1: ambiguous requirement with two plausible readings.
  - Ruling to record: chosen reading + why, recorded in the task/plan notes.
  - Proceed: implement the chosen reading; flag the alternative in review.
- Stop condition 2: missing upstream input from a task that is not yet complete.
  - Ruling to record: assumed input shape + source task, recorded in the task/plan notes.
  - Proceed: build against the assumption; reconcile when the upstream task lands.
- Stop condition 3: tool or environment failure blocking verification (flaky infra, unavailable service).
  - Ruling to record: failure signature + skipped check, recorded in the task/plan notes.
  - Proceed: continue with remaining checks; re-run the skipped check in verify.
- Stop condition 4: conflicting guidance between plan text and skill prose.
  - Ruling to record: which source won + why, recorded in the task/plan notes.
  - Proceed: follow the winning source; note the conflict in the ship summary.

**Exit criteria:**
- [ ] Every stall risk matched to one of the 4 stop conditions
- [ ] Ruling to record noted before proceeding
- [ ] Proceed action executed — never a silent stall

---

## WORKTREE-FIRST

Worktree-first: execute runs in an isolated worktree, ship merges from it. Never build directly in the main worktree when a worktree can isolate the change.

- Create/use (native-first): \`worktree_create({ name: "<feature>" })\` — use returned absolute \`directory\`, never assume \`../<feature>\`; then \`session_move({ directory })\` with move-back owner. Run execute + verify inside the worktree. CLI fallback (\`git worktree add\`) only when native unavailable — single-path rule (native XOR CLI, never mixed).
- env-detect: detect worktree vs in-place before ship via \`worktree_list\` directory match (worktree vs in-place determines merge + cleanup path; \`git worktree list\` CLI-fallback only).
- merge-verify: checks green before merge — lint + typecheck + test + build all pass before merge.
- cleanup: remove worktree after merge via \`worktree_remove({ directory: <absolute> })\` (no prune; \`force\` only on user confirmation; CLI \`git worktree remove\` + \`git worktree prune\` fallback only).

**Exit criteria:**
- [ ] execute ran in a worktree (\`worktree_create\` used; \`git worktree add\` CLI-fallback only) or in-place justified
- [ ] env-detect recorded (worktree vs in-place)
- [ ] merge-verify: checks green before merge
- [ ] cleanup: worktree removed after merge

Repo law: PR targeting dev — dev, never master. Merge commit ONLY, never squash — squash merge is disabled at repo level.

---

## ANTI-PATTERNS

| Anti-Pattern | Correct Action |
|-------------|----------------|
| Skip plan / Seraph / Smith for large tasks | Run all plan gates — you'll miss edge cases |
| Skip TDD in execute | Write test FIRST, always |
| Skip verify DoD | Run full suite + lsp_diagnostics before proceeding |
| Skip review panel for medium+ | Run the 6-agent review-work panel once |
| Skip secure for auth work | Security audit required |
| Proceed after stage failure | Fix first, then continue |
| Report done without evidence | Show verification output |
| Add a per-task review gate | Review once with the review-work panel |
| Build in the main worktree | Worktree-first: create and use an isolated worktree |
`,
}
