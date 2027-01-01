# Orchestration

> **Audience:** User

Matrixx coordinates work through a team of 21 named agents, each with its own role, tools, and prompt shape. You never manage the roster by hand. You give the system a goal, a plan, or a keyword, and the orchestrator routes the work through three layers: planning, execution, and workers.

This page explains the layers, the delegation mechanics, and the two execution modes. For the full per-agent reference, see [Agents](../reference/agents.md). For task and plan files, see [Tasks and Plans](tasks-and-plans.md).

## The Three Layers

| Layer | Agents | What happens |
|-------|--------|--------------|
| **Planning** | Oracle, Seraph, Smith | Oracle interviews you and writes a plan to `.matrixx/plans/`. Seraph analyzes the request for hidden gaps and ambiguity. Smith reviews the plan against its acceptance bar. |
| **Execution** | Niobe | A `/start-work` session orchestrator. It reads the plan, decomposes it into task waves, delegates each task, verifies results, and reports. It does not write implementation code itself. |
| **Workers** | Mouse categories + specialists | Leaf executors: `mouse-*` category workers for implementation, plus named specialists such as `trinity` (codebase search), `operator` (docs and research), and `merovingian` (hard diagnosis). |

The layers are strict. Planning agents produce plans, not code. Niobe orchestrates, not implements. Workers implement, and they cannot delegate further.

### Why the layers work

The split keeps context small at every level. The main session holds the goal and the plan, never the file-level detail of every change. Niobe holds wave state, never implementation. Workers hold file detail, never the plan. Compaction can hit any level without losing the ledger, because the ledger (tasks, plans, notepads) is on disk.

### Planning: Oracle, Seraph, Smith

Ask for a plan in conversation ("plan the auth migration") or ask Morpheus to route to Oracle. There is no `@plan` routing keyword. Oracle asks clarifying questions, then writes a markdown plan with numbered checkboxes to `.matrixx/plans/<name>.md`. Plan names are kebab-case; `plan_list` silently skips any other filename, so a renamed plan drops out of `/start-work` selection until it is renamed back.

Before the plan drives work, Seraph runs a gap analysis on the request: hidden intentions, ambiguity, and likely failure points. After Oracle writes the plan, Smith reviews it. `plans.smith_max_review_rounds` in `matrixx.jsonc` (default 8, min 2, max 20) bounds how many review rounds Oracle and Smith trade before the plan ships. Both gates are part of the default planning pipeline, not optional extras: `process.strict_gates.seraph` and `process.strict_gates.smith` default to `true`, and setting either to `false` is an explicit recorded opt-out.

### Plan quality gates

A plan is not a loose markdown file. It passes three gates before `/start-work` runs it:

1. **Section contract.** Plans follow ten canonical H2 sections: TL;DR, Context, Work Objectives, Global Constraints, Verification Strategy (MANDATORY), Execution Strategy, Review Focus, TODOs, Commit Strategy, Success Criteria. Content after an `## Appendix` heading is exempt from section-ordering checks.
2. **Contract validation.** `plan_create` and `plan_update` enforce the strict contract before writing and reject violations with `{ error: "plan_contract_violation", message, errors }` without persisting (for `plan_update` the existing file stays byte-identical). `validatePlanContract` stays advisory for non-tool callers. A hard size cap (140,000 bytes) still applies.

**Soft render cap.** `plan_read` returns at most 40,000 rendered bytes per call. Paginate with `offset`/`limit`, or read a single `section`, when a plan is larger.
3. **Progress grammar.** Only column-0 checkboxes count toward progress, and numbered boxes win over plain ones when both exist. DoD items are indented so they never count.

Section ids, the edit protocol (`plan_read` hashlines and `plan_update` with `LINE#ID` anchors), and the size caps are covered in [Tasks and Plans](tasks-and-plans.md).

### Execution: Niobe

Niobe is reached in exactly one way: the `/start-work` command. You never delegate to Niobe through `subagent()`, and Niobe is not part of the delegation roster. `/start-work` finds the plan, tracks progress in `.matrixx/mission.json` (`active_plan`, `started_at`, `session_ids`, `plan_name`), and hands execution to Niobe. A rerun in a fresh session resumes from the last unchecked task, because plans and tasks are file-backed.

Inside the session, Niobe:

1. Reads the plan through `plan_tasks` (manifest) and `plan_read` (sections).
2. Creates tasks with `task_create`, one wave at a time, wiring dependencies with `blockedBy`.
3. Fires each wave's workers with `subagent()` in parallel.
4. Absorbs completion messages, verifies results, and moves to the next wave.
5. Marks tasks `completed` as they finish, which flips the matching plan checkbox through the task-to-plan auto-sync.

Every one of these steps is observable: task files in `.matrixx/tasks/`, the plan's checkboxes, and each worker's notepad under `.matrixx/notepads/` record what happened, independent of any session's memory.

The wave discipline has two rules. First, never parallelize a check with the work it checks: the review of a child's output runs after that child completes. Second, wave 2 fires only after wave 1's tasks are absorbed and their results verified. Independent tasks run concurrently; dependent tasks serialize through `blockedBy`.

### Workers: Mouse and the Specialists

Mouse workers are the leaf executors. Each receives a detailed prompt (task, expected outcome, required skills and tools, must do, must not do, context), tracks its own tasks, and must leave diagnostics clean before marking work complete. Mouse workers cannot delegate further and cannot touch plan files.

Specialists are named agents you can delegate to directly:

| Agent | Use for |
|-------|---------|
| `trinity` | Fast codebase search: where is X, which file has Y |
| `operator` | External facts, docs, OSS examples, web research |
| `merovingian` | Read-only hard diagnosis and architecture review |
| `sentinel` | Security audit, read-only |
| `construct` | PDF, image, and diagram analysis |
| `cipher` | DSLs, grammars, parsers, code generation |
| `sati` | Frontend work (React, Svelte, accessibility, performance) |

## The Agent Roster

21 built-in names, registered in `src/agents/registry/index.ts` (`BuiltinAgentNameSchema` in `src/config/schema/agent-names.ts`): 13 core agents plus 8 `mouse-*` workers. Oracle is built dynamically from its metadata rather than a static definition.

| Group | Names |
|-------|-------|
| Core (13) | `morpheus`, `keymaker`, `oracle`, `merovingian`, `operator`, `trinity`, `construct`, `seraph`, `smith`, `niobe`, `cipher`, `sentinel`, `sati` |
| Mouse workers (8) | `mouse-construct`, `mouse-source`, `mouse-rabbit-hole`, `mouse-glitch`, `mouse-bullet-time`, `mouse-blue-pill`, `mouse-the-one`, `mouse-transmission` |

Mouse categories describe intent, not models:

| Category | Intent |
|----------|--------|
| `mouse-source` | Deep implementation |
| `mouse-construct` | Frontend and UI work |
| `mouse-rabbit-hole` | Deep analysis and debugging |
| `mouse-glitch` | Creative, unconventional problem solving |
| `mouse-bullet-time` | Trivial fixes |
| `mouse-blue-pill` | Conservative, safe changes |
| `mouse-the-one` | Bold, transformative changes |
| `mouse-transmission` | Documentation and prose |

You name the kind of work; the system picks the model and prompt shape at runtime. Models resolve from your configured providers through per-agent fallback chains (`src/shared/model/model-requirements.ts`), so nothing in this page is pinned to a model name. Worker agents run at temperature 0.1 (Seraph uses 0.3). Any agent or category can be repointed to a different model or provider in `matrixx.jsonc`.

## Delegation with subagent()

All delegation goes through the native `subagent()` call. The child session runs in the background; the parent receives a completion message when it goes idle, and the full child transcript is readable with `session_read(sessionID=...)`. `subagent_control(action="wait" | "cancel", session_id=...)` manages running children.

| Argument | Role |
|----------|------|
| `agent` | Names the worker: a `mouse-*` category or a named agent such as `trinity` or `operator` |
| `description` | 3-5 word task title. It becomes the child's task title. |
| `prompt` | The full task brief. Children start with fresh context, so the brief must be self-contained. |
| `load_skills` | Prepends domain skills (for example `["tdd-enforcer"]`, `["playwright"]`). For prose work, `load_skills=[]` is intentional: all 71 built-in skills are domain-specific. |
| `sessionID` | Continues an existing child session instead of spawning a new one. Same agent, same sessionID. |

Children are independent by default. Fire a wave in one turn, absorb the completions, then continue. Delegation depth is 1: children cannot spawn children.

The host covers the rest of the lifecycle, so orchestrators do not re-implement it (per the OpenCode v2.7 release notes): the host waits for pending background work before it reports a turn complete, its compaction checkpoints already carry `<subagents>` and `<background-work>` sections (the Matrixx compaction prompt tells the summarizer not to duplicate them), shell hooks rewrite only the command string and leave sibling arguments like `persistent: true` intact, and a Code Mode shell call defaults to a 600-second timeout and cancels the process tree through an `AbortSignal`. Fire children, absorb completions, and keep long work in subagents rather than one long shell call.

```text
# Parallel wave: fire both, absorb completions, then act
subagent(agent="trinity", load_skills=[], description="Find auth handlers",
         prompt="Find login/signup handlers and token validation in src/. Return file paths and patterns.")
subagent(agent="operator", load_skills=[], description="Find JWT rotation docs",
         prompt="Find current refresh-token rotation strategies from OWASP and library docs.")

# After each child idles, read what it produced if the completion was truncated
session_read({ session_id: "ses_..." })

# Continue a specific child (same agent, its sessionID):
subagent(agent="trinity", sessionID="ses_...", description="Continue search", prompt="...")
```

## The Process Ladder and Modes

Work runs on a 7-stage process ladder (`PROCESS_STAGES` in `src/features/process-contract/constants.ts`):

`intake → plan → execute → verify → review → secure → ship`

`MODE_REGISTRY` (`src/features/process-contract/registry.ts`) declares 11 process modes, each selecting its stages and entry/exit artifacts:

| Mode | Stages | Entry → Exit |
|---|---|---|
| `full` | all 7 | request → PR to dev + verdict + evidence |
| `small-change` | intake → execute → verify → ship | request → PR to dev |
| `bug-fix` | intake → plan → execute → verify → review → ship | bug report/reproducer → PR to dev |
| `bug-hunt` | intake → plan → execute → verify → review → ship | hunt scope → findings report |
| `refactor` | intake → plan → execute → verify → review → ship | refactor target → PR to dev |
| `bdd` | intake → plan → execute → verify → review → ship | BDD contract → PR to dev |
| `security-audit` | intake → plan → execute → verify → secure → ship | audit scope → sentinel report `.matrixx/audits/<run-N>/` |
| `quality-audit` | intake → verify → ship | audit scope → advisory quality report |
| `research` | intake → plan → execute → verify → ship | research question → research report |
| `redpill` | all 7 | request → PR + overlay state |
| `matrix-loop` | all 7 | plan → loop verdict + PR |

Modes can override gates (for example `quality-audit` skips plan review and security unless security-related, and `research` skips the review panel and security). The shared definition of done is `bun run test` plus clean `lsp_diagnostics` (0 errors); the command list comes from `process.definition_of_done.commands` (default `["bun run test"]`) and is resolved through the active process config.

**Enforcement boundary.** Gate overrides (`skip` / `skip-unless` / `advisory`) and the Oracle always-Seraph / always-Smith plan gates are prompt-level contracts, not runtime code evaluators: `process.strict_gates` only toggles the planning gates `seraph` and `smith` (see `src/config/schema/process.ts`), and a `skip-unless` condition is honored by the agent following the mode's stage instructions. The TDD gate verifies that a task declares `tdd-enforcer` in `load_skills`; it does not inspect whether test files were written before implementation.

## Execution Modes: Keymaker vs Morpheus + redpill

| Aspect | Keymaker | Morpheus + `rp` / `redpill` |
|--------|----------|------------------------------|
| What | Dedicated agent for autonomous deep work | Keyword that activates redpill mode in the current session |
| Doctrine | Autonomous reasoning, self-directed | The Matrixx Manifesto: reproducible evidence over assertion, pre-registered criteria, honest stop conditions |
| Planning | Self-plans during execution | Uses Oracle plans when available, explores autonomously otherwise |
| Best for | Deep architectural reasoning, hard debugging, cross-domain synthesis | General complex tasks, "just do it" scenarios |

How to choose:

- **Use Keymaker** for problems that specifically benefit from slow, fully autonomous reasoning: designing a plugin system, tracing a race condition across many files, migrating a database with zero downtime.
- **Use `rp`** (stay in Morpheus, type `rp fix the failing tests`) for well-scoped complex tasks where existing patterns can be followed. This covers most complex work.
- `/redpill` and `/end-redpill` toggle the mode at runtime; the doctrine gates are in [Doctrine: Redpill Manifesto](../doctrine/redpill-manifesto.md) and [Doctrine: Software Pack](../doctrine/redpill-domain-software.md).

## Async Work: the Matrix Loop

`/matrix-loop` starts a self-referential loop that keeps working a task across prompt iterations until a completion promise is output on full completion or the iteration cap is reached (configurable, default 100). `/rp-loop` is the same loop with redpill active, `/cancel-loop` stops it. The loop is the right tool for long, grindy tasks that you want to run without a plan file; planned multi-session work goes through Oracle plans and `/start-work` instead.

| Situation | Reach for |
|-----------|-----------|
| One long grindy task, no requirements doc, iterate until done | `/matrix-loop` (or `/rp-loop` with redpill active) |
| Multi-task work with dependencies and acceptance criteria | Oracle plan + `/start-work` |
| A loop that will not converge | `/cancel-loop`, then plan the remaining work |

## Wisdom Accumulation: Notepads

Every task gets a markdown notepad under `.matrixx/notepads/`, created automatically by the `task-notepad-writer` hook. Tasks linked to a plan write into that plan's bucket; everything else lands in `adhoc/`. The notepad holds Findings, Blockers, Questions, and Results sections that survive compaction and restarts, and a `## Completion` stamp is appended when the task finishes. Later tasks in the same plan can read what earlier workers learned, so mistakes are not repeated. The layout, bucket rules, and scaffold are in [Tasks and Plans](tasks-and-plans.md).

## Handoff and Long Sessions

Orchestration survives session boundaries three ways. `/handoff` writes a structured summary to `.matrixx/handoff.md`, and `/pickup` restores it in a fresh session; `/start-work` resumes from the last unchecked plan task on its own; and file-backed tasks plus notepads carry the remaining work across compaction. `/stop-continuation` pauses automated continuation when you want a session to sit still. Context-window mechanics are in [Context Management](context-management.md).

## Commands

| Command | Purpose |
|---------|---------|
| (planning, no command) | Ask Oracle or Morpheus for a plan in conversation |
| `/start-work` | Execute a plan: find or resume via `mission.json`, switch to Niobe |
| `/completion-review <plan-name>` | Explicit-only post-execution review of a finished plan |
| `/matrix-loop`, `/rp-loop`, `/cancel-loop` | Start or stop a self-referential dev loop |
| `/redpill`, `/end-redpill` | Toggle redpill mode at runtime |
| `/task-list`, `/cleanup-tasks` | Inspect and clean task state |
| `/stop-continuation` | Pause automated continuation |
| `/handoff`, `/pickup` | Hand off a session, resume from a handoff |
| `/refactor`, `/research`, `/remove-deadcode` | Guided workflows that plug into the same workers |

Full command reference: [Commands](../reference/commands.md).

## Configuration

```jsonc
{
  // Orchestration master switch and planner wiring
  "morpheus_agent": {
    "disabled": false,       // orchestration master switch (default: false)
    "planner_enabled": true, // enable Oracle (default: true)
    "replace_plan": true     // replace the default plan agent with Oracle (default: true)
  },
  // Plan review rounds before Oracle and Smith agree (default 8, min 2, max 20)
  "plans": {
    "smith_max_review_rounds": 8
  }
}
```

Custom Mouse categories and per-agent model overrides are configured in `matrixx.jsonc`. Schema: `https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json`. See [Configuration](../reference/configuration.md).

## Example: From Request to Completed Plan

```text
User: "Add refresh-token rotation to the auth service."

1. Planning   Morpheus routes to Oracle. Seraph flags a gap (storage of the old
              token). Smith reviews the draft; one round of fixes.
              Output: .matrixx/plans/refresh-token-rotation.md

2. Execution  User runs /start-work. Niobe reads the plan, creates wave 1
              tasks (independent), then wave 2 tasks blocked on wave 1 ids.

3. Workers    Wave 1 fires mouse-source twice in parallel (key rotation logic,
              token revocation) plus trinity (find test conventions).
              Wave 2 fires after wave 1 completes: mouse-bullet-time for docs.

4. Verify     Niobe runs the plan's verification strategy, marks tasks
              completed, and reports. Plan checkboxes flip automatically.

5. Review     /completion-review refresh-token-rotation gives an explicit,
              evidence-based verdict on the finished plan.
```

## Example: A Parallel Wave Inside a Session

```text
# Wave 1: three independent children, fired in one turn
subagent(agent="mouse-source", load_skills=["tdd-enforcer"],
         description="Implement rotation endpoint",
         prompt="Implement POST /auth/refresh per plan section 4. RED then GREEN.")
subagent(agent="mouse-source", load_skills=[],
         description="Add revoked-token store",
         prompt="Add a revocation table and check helper per plan section 5.")
subagent(agent="trinity", load_skills=[],
         description="Find existing test helpers",
         prompt="Find integration test setup for the auth routes. Return file paths.")

# Children run concurrently. On each completion message: verify the result,
# then fire wave 2 only for tasks whose blockers are now satisfied.
```

## Troubleshooting

| Symptom | Cause and fix |
|---------|---------------|
| `/start-work` lists plans instead of starting | Multiple plans are live; pick one, or archive finished plans. Only single-plan runs auto-select. |
| `/start-work` cannot find a plan | `plan_list` silently skips non-kebab filenames; rename the file to kebab-case. |
| A child session's completion was truncated | Read the child transcript with `session_read(sessionID=...)`. |
| Work restarted from scratch | `mission.json` was missing or the plan was complete; check `.matrixx/mission.json` before rerunning. |
| A worker claims done but the build fails | Workers must leave diagnostics clean; re-issue the task with the failing check in the prompt. |
| An orphaned task from a dead session drives continuation | Mark it `completed` or `deleted` so the store stays honest; foreign tasks are visible project-wide. |
| Delegation hit the depth cap | Depth is 1: children cannot spawn children. Flatten the request into two sequential waves instead. |

## Related

- [Agents](../reference/agents.md): the full agent roster with roles and fallback chains
- [Skills](../reference/skills.md): how `load_skills` shapes worker prompts
- [Commands](../reference/commands.md): all built-in commands with arguments
- [Tasks and Plans](tasks-and-plans.md): task files, plan grammar, handoff, notepads
- [Configuration](../reference/configuration.md): `morpheus_agent`, `plans`, categories, model overrides
- [Doctrine: Redpill Manifesto](../doctrine/redpill-manifesto.md): the values redpill mode enforces
- [Doctrine: Software Pack](../doctrine/redpill-domain-software.md): the software-specific gates
