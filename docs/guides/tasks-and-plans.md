# Tasks and Plans

> **Audience:** User

Matrixx tracks work in two file-backed stores inside `.matrixx/`: JSON task records in `.matrixx/tasks/` and markdown plans in `.matrixx/plans/`. Both survive `/clear`, compaction, and process restarts, because the state lives on disk, not in the session. A third store, `.matrixx/notepads/`, gives every task a markdown notepad that captures findings and blockers as the work happens.

This page covers all three stores, the tools that touch them, and the commands that connect them. The internal storage mechanics are in [Task Storage Internals](../internals/task-storage.md).

## Tasks

### The task store

Each task is one JSON file, `T-{uuid}.json`, in `.matrixx/tasks/`. The directory is project-scoped by default and gitignored, so tasks stay local per clone. There is no index file; the directory listing is the index. Cross-session by design: `task_list` shows the union of all sessions' tasks in the project, so a task created in another session is still visible here.

A task record carries:

| Field | Meaning |
|-------|---------|
| `subject` | Imperative one-liner: "Run integration tests" |
| `description` | What the task involves; empty allowed |
| `status` | `pending`, `in_progress`, `completed`, or `deleted` |
| `activeForm` | Present continuous for in-flight display: "Running tests" |
| `blocks` / `blockedBy` | Dependency edges, as task IDs |
| `owner` | Optional agent name |
| `metadata` | Free-form object. `planName` links a task to its plan and drives notepad buckets |
| `parentID` | Optional parent task ID, making this a subtask |
| `priority` | Optional `low` / `medium` / `high`. Currently stored but not read back by any feature, so do not rely on it for ordering |

### Task tools

Five tools manage the store. They are the only sanctioned writers: raw bash edits of `.matrixx/tasks/T-*.json` are blocked by the `task-edit-guard` hook.

| Tool | Purpose |
|------|---------|
| `task_create` | Create one or more tasks. Returns `{ tasks: [...], errors: [...] }`, always, even for a single task. Deduplicates a repeat subject within a 10-minute window. |
| `task_update` | Change status, subject, owner, or deps. Dependencies are additive only: `addBlockedBy`/`addBlocks` merge, nothing removes. |
| `task_get` | Read one task. Returns `null` when the ID is missing or malformed. |
| `task_list` | List active (`pending`/`in_progress`) tasks. Resolves `blockedBy` entries whose blocker is completed, so a task with an empty resolved `blockedBy` is runnable now. Accepts `parentID` to filter subtasks. |
| `task_cleanup` | Delete completed tasks. `olderThan: "7d"` keeps recent ones; with no argument it deletes all completed. |

### Statuses and discipline

Statuses are `pending`, `in_progress`, `completed`, and `deleted` (terminal). The working discipline is one task `in_progress` per agent at a time: mark it `in_progress` before starting, `completed` immediately after, never batch completions. Completed tasks unblock dependents automatically through the `task_list` filter, so you rarely need to touch `blockedBy` again after creation.

Dependencies are set once, at `task_create` time, or grown later with `addBlockedBy`. There is no dependency removal; if a dependency was a mistake, complete or delete the blocker instead.

A task with a `parentID` is a subtask. Subtasks whose parent is completed or deleted count as resolved and stop showing up as open work, so finishing a parent is enough to retire its leftover children.

### Scope: project and global

The default scope is `project` (`.matrixx/tasks/` per project). Setting `tasks.scope: "global"` in `matrixx.jsonc` moves the store to `~/.config/opencode/tasks/{listId}` instead. `tasks.storage_path` overrides the directory outright. The list ID resolves from the `REDPILL_TASK_LIST_ID` environment variable, then `tasks.task_list_id`, then the working directory. Legacy tasks in the old global layout migrate lazily: the first `task_create` in an empty project directory copies them in, and a log line records it.

### Task configuration

```jsonc
{
  "tasks": {
    "scope": "project",             // or "global"
    // "storage_path": "/abs/dir",  // explicit override, bypasses scope
    // "task_list_id": "my-list",   // alternative to REDPILL_TASK_LIST_ID
    "session_scoped": true,         // continuation only considers this session's tasks
    "stale_after_hours": 24,        // pending tasks idle this long go stale
    "pollTimeoutMs": 600000         // blocking poll budget (10 minutes)
  }
}
```

The task system itself is always on. `tasks.enabled: false` is parsed but ignored, and Matrixx prints a deprecation warning telling you to remove the key; there is no master switch. Legacy fallback keys still parse with lower precedence: `morpheus.tasks.*` fills any `tasks.*` keys you omit, and `task.pollTimeoutMs` feeds `tasks.pollTimeoutMs`. Explicit `tasks.*` always wins. The deprecated `experimental.task_system` and `new_task_system_enabled` keys are ignored entirely.

## Plans

### Where plans live

Plans are markdown files at `.matrixx/plans/<name>.md`, written by Oracle during planning. Filenames are kebab-case; `plan_list` silently skips anything else. A plan follows a ten-section contract (TL;DR, Context, Work Objectives, Global Constraints, Verification Strategy (MANDATORY), Execution Strategy, Review Focus, TODOs, Commit Strategy, Success Criteria). Content after an `## Appendix` heading is exempt from section checks. Archived plans live under `.matrixx/plans/_archive/` and drop out of listings and `/start-work` selection.

### Plan tools

Generic `Write`, `Edit`, and `Read` on `.matrixx/plans/*.md` is blocked, as is bash (`sed`, `python`, `echo >`, and friends). Plans have their own tools:

`plan_create` and `plan_update` enforce the strict section contract and reject violations with `plan_contract_violation` without writing; `plan_update` leaves the existing bytes unchanged.

| Tool | Purpose |
|------|---------|
| `plan_create` | Create a plan (kebab-case `<name>.md`). Enforces the strict section contract before writing; violations are rejected with `plan_contract_violation` without persisting. The hard size cap (140,000 bytes) also rejects a write. |
| `plan_read` | Read a plan. Returns hashline-tagged lines, each carrying a `LINE#ID` anchor you need for edits. Supports `offset`/`limit` pagination and a `section` selector. |
| `plan_tasks` | Compact manifest: progress, numbered tasks, definition of done. No plan body. Degrades gracefully on over-cap plans instead of failing. |
| `plan_list` | List plans with per-entry progress (`total`, `completed`, `remaining`, `isComplete`). Non-kebab filenames are silently skipped. |
| `plan_update` | Edit via `LINE#ID` anchors from a prior `plan_read`. Enforces the strict section contract before writing; violations are rejected with `plan_contract_violation` and the existing file stays byte-identical. |
| `plan_delete` | Remove a plan file. |

### Progress grammar

Progress counting is column-anchored:

- Top-level numbered boxes (`- [ ] 1. Do X`, `- [x] 2. Do Y`) are the tracked tasks. When numbered lines exist, they win; mixed numbered and plain top-level boxes means the plain ones are ignored.
- When no numbered lines exist, all top-level `- [ ]` / `- [x]` boxes count.
- Indented boxes (`  - [ ] DoD check`, acceptance criteria, verification checklists) never count toward progress, at any indent depth.

Write executable TODOs as numbered top-level boxes and keep Definition-of-Done items indented. That one habit keeps `plan_list` and `/start-work` progress numbers honest.

A plan with zero counted tasks is never complete: the progress counter reports `isComplete: false` and `needsTriage: true`, and `isPlanComplete` returns false for `total <= 0`, so an empty or design-only plan is routed to triage rather than reported as done. The completion-review admission gate checks `needsTriage` before `isComplete`.

### Reading and editing plans

`plan_read` output is hashline-tagged. Copy the `LINE#ID` tags exactly (`12#MB`) and pass them to `plan_update`; the tool edits by anchor, not by line guess. Anchor ids come from the last read, so re-read before a second round of edits to the same file.

Reading is sized but never blocked:

- A whole-file read is refused only above a soft render cap (40,000 rendered bytes per call); it returns the outline and a hint instead of content.
- A `section` selector (a section id such as `todos`, or the kebab id of any custom heading) returns just that section. `section` wins over `offset`/`limit` when both are supplied.
- Paginated reads (`offset`/`limit`) work at any file size.

```markdown
## Execution Strategy

Work in two waves. Wave 1 is independent; wave 2 depends on wave 1.

### TODOs

- [ ] 1. Add revocation table migration
  - [ ] Definition of done: migration applies and rolls back cleanly
- [ ] 2. Add revocation check to the auth middleware
```

```text
# Flip the first checkbox: edit by LINE#ID anchor, never by sed
plan_read({ path: ".matrixx/plans/refresh-token-rotation.md" })
# -> lines carry anchors, e.g.  14#QK|- [ ] 1. Add revocation table migration

plan_update({
  path: ".matrixx/plans/refresh-token-rotation.md",
  edits: [{ op: "replace", pos: "14#QK",
            lines: ["- [x] 1. Add revocation table migration"] }]
})
```

Completing a linked task does this flip for you: `task_create` and `task_update` run a task-to-plan auto-sync after the task lock is released, and a high-confidence link flips the matching checkbox on `status: "completed"`. The linkage is a convention (via `metadata.planName`), not a foreign key; unlinked completions do not touch the plan.

## Running a Plan: /start-work

`/start-work` is the execution trigger. The command is a read-only template; the `start-work` hook is the single writer of `.matrixx/mission.json` (`active_plan`, `started_at`, `session_ids`, `plan_name`) and routes execution to the `niobe` agent. What happens, in order:

1. Lists plans via `plan_list` at `.matrixx/plans/`, each entry with progress.
2. Reads `.matrixx/mission.json` if it exists; the template treats it as read-only.
3. If a plan is in flight and incomplete: the hook appends the current session to `session_ids` and execution resumes from the last unchecked task.
4. Otherwise: auto-selects when exactly one plan exists; when several exist, lists them and asks.
5. Reads the plan (`plan_tasks` manifest, then section reads), builds task waves, and starts executing.

Niobe, the session orchestrator, delegates each wave in parallel with `subagent()`, verifies results, and marks tasks completed. Progress numbers come from checked versus unchecked boxes, so the plan file stays the single source of truth. When a plan is reported as `degraded` (over the read cap), it is still fully workable: use section reads.

## Reviewing a Plan: /completion-review

`/completion-review <plan-name>` runs a post-execution review of a finished plan through the `completion_review` tool. It is explicit-only: no hook, no idle handler, no automatic trigger. Give it the plan name as it appears in `plan_list` (kebab-case); a non-kebab name resolves to nothing and the review stops with a clear error rather than substituting another plan.

The tool has two actions: `"gather"` is read-only (validates the plan, gathers deterministic facts, evaluates the admission gate, and detects missing model sections), and `"write"` accepts the `review-work` 6-agent panel's model dimensions (2, 3, 4, 6, 8 — seats #1 Goal Verifier and #3 Code Reviewer are `merovingian`), recomputes the deterministic dimensions itself, and writes `.matrixx/reviews/<plan>.md` plus a `.json` sidecar. Admission requires `isComplete === true`, `needsTriage === false`, and an independent corroborating signal; a zero-task plan is never complete. The review never writes into the plan file.

## Handoff Between Sessions

When context is degrading or a session must end, `/handoff` writes a structured summary to `.matrixx/handoff.md` through the `handoff` tool (the command gathers the context; the tool validates and writes the file). The next session restores it with `/pickup`.

```text
Session A (running long):
  /handoff        # gathers context, calls handoff({ action: "create" }),
                  # which validates and writes .matrixx/handoff.md

Session B (fresh):
  /pickup         # calls handoff({ action: "read" }); stops with a clear
                  # error if no handoff exists; then marks it consumed
                  # with handoff({ action: "archive" }) so it is not
                  # picked up twice
```

Tasks make handoffs cheap: Session B runs `task_list`, sees exactly which tasks are still `pending`, and continues from there. Tasks are the durable ledger; the handoff file is the narrative around them. A handoff is consumed on pickup, so it cannot be restored twice by accident.

### When to hand off vs when to just resume

`/start-work` alone is enough when the plan and tasks capture everything. Add `/handoff` when session-specific judgment matters: decisions made in conversation, debugging state that never made it into a task, or a context window close to full.

## Notepads

Every task gets a markdown notepad automatically. The `task-notepad-writer` hook creates it on `task_create` and stamps a `## Completion` section on the task's `task_update` to `completed`. The point is durable memory across compaction: findings and blockers live in the repo directory, not in a context window.

### Layout

Notepads live under `.matrixx/notepads/` in one flat directory per bucket. A notepad's filename is `<index>-<subject-slug>.md`, with the subject slugified (max 60 chars) and the index derived from the files already in the bucket. The layout is flat on purpose: no nested paths, no special characters in filenames, and the sorting order matches creation order.

### Bucket resolution

Each task lands in one of two buckets:

| Bucket | When |
|--------|------|
| `<plan-name>/` | The task's `metadata.planName` is set and the plan file exists in `.matrixx/plans/` |
| `adhoc/` | No plan name, or the plan file is missing |

The resolution is idempotent and marker-based: the notepad's `**Task ID**: <id>` header line is the durable marker, so re-running `task_create` for the same task finds the existing notepad and writes nothing. A task whose plan vanished keeps its notepad in the adhoc bucket rather than being orphaned.

### Scaffold

```markdown
# Task: Rotate the refresh-token signing key
**Task ID**: T-3f2c8a90-...
**Status**: pending

## Findings

(Record what you learn about this code as you work: patterns, conventions, gotchas, useful references.)

## Blockers

(Anything blocking progress. Be specific: file path, line, error, workaround if any.)

## Questions

(Open questions to revisit later. Don't lose them when context compacts.)

## Results

(Summary on completion. What changed, what was verified, what remains.)
```

The sections are append-only in spirit: record into them as you work, and the hook appends the `## Completion` stamp (with `completed_at` and status) when the task finishes. The same hook handles creation and completion; there is no separate step to remember.

### Disabling

Notepad writing is a hook. Add `"task-notepad-writer"` to `disabled_hooks` in `matrixx.jsonc` to turn it off; the task and plan stores keep working.

## Worked Examples

### Create, delegate, complete

```text
t = task_create({ subject: "Run integration tests",
                  description: "bun test after the auth refactor",
                  blockedBy: ["T-a1b2...", "T-c3d4..."] })
# -> { tasks: [{ id: "T-e5f6...", subject: "Run integration tests" }], errors: [] }

task_update({ id: "T-e5f6...", status: "in_progress", owner: "morpheus" })
# ... the work happens (delegate with subagent if it is implementation) ...
task_update({ id: "T-e5f6...", status: "completed" })

task_list({})          # runnable-now tasks, blockers resolved
task_cleanup({ olderThan: "7d" })   # sweep old completed tasks
```

### A plan-edit round trip

```text
# 1. Find the plan and its progress
plan_list({})
# -> refresh-token-rotation.md   progress: 3/8, remaining: 5

plan_tasks({ path: ".matrixx/plans/refresh-token-rotation.md" })
# -> manifest: numbered tasks, which are done, what is next

# 2. Read the section you need (hashline anchors come back with it)
plan_read({ path: ".matrixx/plans/refresh-token-rotation.md",
            section: "todos" })

# 3. Edit by anchor
plan_update({ path: "...",
              edits: [{ op: "replace", pos: "14#QK",
                        lines: ["- [x] 1. Add revocation table migration"] }] })
```

### A session handoff loop

```text
# Monday morning: /start-work on refresh-token-rotation, finish 3 of 8 tasks,
# session ends. Monday afternoon, fresh session:

/start-work
# -> finds .matrixx/mission.json with an incomplete plan
# -> appends this session to session_ids
# -> "Resuming ... 3 of 8 tasks complete", continues from task 4

# Context degrades by Friday:
/handoff
# ... new session ...
/pickup
# -> handoff context loaded, task_list shows the remaining pending tasks
```

### Notepad in action

```text
task_create({ subject: "Rotate the refresh-token signing key",
              metadata: { planName: "refresh-token-rotation" } })
# hook writes .matrixx/notepads/refresh-token-rotation/0-rotate-the-refresh-token-signing-key.md

# ... the worker records findings and blockers in the notepad as it works ...

task_update({ id: "T-3f2c...", status: "completed" })
# hook appends:
#   ## Completion
#   - completed_at: 2026-11-28T17:36:00.000Z
#   - status: completed
```

## Related

- [Orchestration](orchestration.md): the three layers and how Niobe runs a plan
- [Task Storage Internals](../internals/task-storage.md): the engineering spec for the store
- [Commands](../reference/commands.md): `/start-work`, `/handoff`, `/pickup`, `/task-list`, `/cleanup-tasks`
- [Tools](../reference/tools.md): tool surface reference
- [Configuration](../reference/configuration.md): every `tasks.*` and `plans.*` key
