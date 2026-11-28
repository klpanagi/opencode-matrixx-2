# Task Storage: Engineering Specification

> **Audience:** Contributor

The file-backed task store is the execution substrate for all of Matrixx. Every orchestrator wave, every delegation ledger, and every plan checkbox ultimately reads or writes `.matrixx/tasks/T-{uuid}.json` files. This page is the engineering spec: data model, persistence protocol, tool API, session scoping, and the invariants that keep the system honest. User-facing usage lives in [Tasks and Plans](../guides/tasks-and-plans.md).

## Design Principles

- **Unconditional store.** The task system has no master switch. `tasks.enabled` is parsed and ignored (with a loud deprecation warning); `experimental.task_system` and `new_task_system_enabled` are deprecated no-ops. Gating decisions go through one predicate, never inline config reads.
- **The directory listing is the index.** No index file, no database. The `T-*.json` glob is the query; `listTaskFiles()` maps it to IDs. Invalid files are skipped silently, never fatal.
- **Claude Code alignment.** Field names (`subject`, `blockedBy`, `blocks`) follow the Claude Code Task tool shape. `TaskObject` is a superset: it adds `activeForm`, `repoURL`, `parentID`, atomic storage, additive deps, metadata merge, and `task_cleanup`.
- **Tools are the only sanctioned writers.** `task-edit-guard` blocks generic `Write`/`Edit` and bash patterns against `.matrixx/tasks/` and `.matrixx/plans/`. There is no sanctioned bash path.
- **Project-scoped by default.** Tasks belong to the clone via `.matrixx/` (gitignored); global scope changes only the path.

## Configuration Surface

### No master gate

`src/shared/config/task-system-gating.ts` is the single source of truth:

- `TASK_SYSTEM_DEFAULT = true`, and `isTaskSystemEnabled(config)` does not derive `enabled` from config. Every legacy toggle (`tasks.enabled`, `experimental.task_system`, `new_task_system_enabled`) is parsed, ignored, and reported once per session.
- Legacy fallbacks keep lower precedence: `morpheus.tasks.*` fills `tasks.*` gaps with the same key names, and `task.pollTimeoutMs` feeds `tasks.pollTimeoutMs`. Explicit `tasks.*` always wins.
- Callers must use `isTaskSystemEnabled` (predicate) or `resolveTasksConfig` (full options). Never read `config.tasks` fields directly.

### `tasks.*` keys (`src/config/schema/tasks.ts`)

| Key | Type | Default | Purpose |
|-----|------|---------|---------|
| `scope` | `"project" \| "global"` | `project` | Storage layout. Project: `.matrixx/tasks`. Global: `<opencode-config>/tasks/{listId}`. |
| `storage_path` | string | unset | Explicit directory override. Absolute paths are used as-is; relative resolves against the project directory (else `process.cwd()`). Bypasses scope resolution. |
| `task_list_id` | string | unset | Force the task list ID; alternative to the `REDPILL_TASK_LIST_ID` env var. |
| `stale_after_hours` | number ≥ 0.25 | 24 | Pending tasks with no file activity for this long are stale and excluded from continuation directives. Fractional hours accepted (floor 0.25); no minutes companion key. |
| `background_stale_after_hours` | number ≥ 0.25 | 2 | Completion-gates-only window: a pending/in_progress task idle this long stops blocking its worker's completion. Separate key because the failure costs differ (missed nudge vs wedged handle). |
| `session_scoped` | boolean | `true` | When true, task-continuation considers only tasks from the current session (or its subagent sessions). |
| `pollTimeoutMs` | number ≥ 60000 | 600000 | Blocking poll budget in ms. Raise it for long-running planners. |

`enabled` exists on the schema (default `true`) for backward compatibility only. Do not add an `enabled` field under the legacy `morpheus.tasks` schema; it does not need one.

### Directory resolution

`getTaskDir(config, directory?)` in `src/features/task-storage/storage.ts` resolves the store directory:

| Scope | Path |
|-------|------|
| `project` (default) | `join(directory, ".matrixx", "tasks")` via `getProjectTaskDir` |
| `global` | `~/.config/opencode/tasks/{sanitizedListId}` |

`resolveTaskListId(config)` orders: `REDPILL_TASK_LIST_ID` env var → `tasks.task_list_id` → working directory. `storage_path` bypasses both when set. A log line records the resolved directory; grep `getTaskDir` in `/tmp/matrixx.log` to audit a resolution.

### Store permissions

Who may reach the store is decided in exactly one place: `src/plugin/handlers/task-permissions.ts`, applied during `applyToolConfig`.

| Object | Grants | Meaning |
|--------|--------|---------|
| `taskStorePermissions` | `task_*` | Tracking only: read and write own records, no delegation. |
| `fullTaskPermissions` | `task_*` + `task` + `teammate` | Tracking plus outgoing delegation. The `task` grant reaches only the removed-tool guard stub, which redirects to `subagent`. |

`deriveTaskPermissions` picks `taskStorePermissions` when the agent declares `permission.task === "deny"` for itself, and `fullTaskPermissions` otherwise. A read-only auditor (Sentinel) is therefore safe without a name list: its self-declared denial is honored automatically.

The code criterion is `isTaskStorePrimary(agent) = agent.mode === "primary" || agent.mode === "all"`, derived from the agent's declared `mode` (`src/agents/shared/agent-config.ts`), never a hardcoded name list. The criterion is one-directional: `mode ∈ {primary, all}` is sufficient for the grant; nothing scans prompts and no test may assert the converse.

**The Mouse carve-out.** Mouse is `mode: "subagent"` and nonetheless receives full task permissions: it executes delegated multi-step work in its own child session and must own the resulting task-store records. Mouse is the standing counter-example to any test or lint rule asserting the converse.

## Data Model

### Two-layer type system

| Layer | File | Type | Notes |
|-------|------|------|-------|
| Storage | `src/features/task-storage/types.ts` | `Task` (`TaskSchema`) | Slim storage model. `id` is a plain string; `threadID` optional. `.strict()`: unknown keys rejected. |
| API | `src/tools/task/types.ts` | `TaskObject` (`TaskObjectSchema`) | Tool I/O model. `blocks`/`blockedBy` default `[]`; `threadID` required. `TaskSchema = TaskObjectSchema` alias exists for Claude-style compat. Also `.strict()`. |

`TaskObject` is `Task` plus a required `threadID` (auto-set to the calling session ID), `repoURL`, and `parentID`. When evolving the model, add the field to the storage `TaskSchema` first, then extend `TaskObjectSchema`, keeping both in sync.

### Schema detail

```text
TaskObjectSchema = z.object({
  id:          z.string(),                         // T-{uuid}, written by generateTaskId()
  subject:     z.string(),                         // imperative: "Implement auth"
  description: z.string(),                         // default ""
  status:      z.enum(["pending", "in_progress", "completed", "deleted"]),
  activeForm:  z.string().optional(),              // "Implementing auth"
  blocks:      z.array(z.string()).default([]),    // IDs this task blocks
  blockedBy:   z.array(z.string()).default([]),    // IDs that block this task
  owner:       z.string().optional(),              // agent name
  metadata:    z.record(z.string(), z.unknown()).optional(),
  repoURL:     z.string().optional(),
  parentID:    z.string().optional(),              // parent task for subtasks
  threadID:    z.string(),                         // REQUIRED, auto-set to context.sessionID
  projectRoot: z.string().optional(),              // auto-set to ctx.directory
  priority:    z.enum(["low", "medium", "high"]).optional(),
  generation:  z.number().int().nonnegative().default(0),
}).strict()
```

Two deliberate limitations to know before you build on them:

- **`priority` has no reader.** It round-trips through create and update, but nothing sorts, filters, or renders on it. Treat it as inert.
- **Input schemas are strict.** `TaskUpdateInputSchema` silently dropping an unknown key would let argument shapes drift from the schema, so the schemas reject unknown keys outright. `threadID` is not on the create input: the tool sets it from the session. `repoURL`/`parentID` are stored-model fields, set at create time.

### Input schemas

| Schema | Declared fields |
|--------|-----------------|
| `TaskCreateInputSchema` | `subject` (required), `description?`, `activeForm?`, `blocks?`/`blockedBy?` (arrays of `TaskIdSchema`), `owner?`, `metadata?`, `repoURL?`, `parentID?` (`TaskIdSchema`), `priority?`. No `threadID`: the tool sets it from the session. |
| `TaskUpdateInputSchema` | `id` (required; pattern-checked in the handler), `subject?`, `description?`, `status?`, `activeForm?`, `addBlocks?`/`addBlockedBy?`, `owner?`, `metadata?`. Additive fields only; no full replace. |
| `TaskGetInputSchema` | `id` (required; pattern-checked in the handler). |
| `TaskListInputSchema` | `parentID?` (declared filter). Status filtering is schema-level; `completed`/`deleted` never appear. |

### ID pattern

`TASK_ID_PATTERN = /^T-[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/` (`src/tools/task/constants.ts`): `T-` followed by dash-separated alphanumeric segments. It rejects truncated IDs (`T-`), trailing dashes (`T-abc-`), and double dashes (`T-a--b`), and matches `generateTaskId()` output (`T-{randomUUID()}`, `src/features/task-storage/generation.ts`). `task_get`/`task_update` run input IDs through `parseTaskId()` and return `{ error: "invalid_task_id" }` on mismatch.

### Status lifecycle

```text
           task_create
               │
               ▼
          ┌─────────┐
          │ pending │◄──────────────────────────────┐
          └────┬────┘                               │
               │ task_update({status:"in_progress"}) │
               ▼                                    │
        ┌──────────────┐                            │
        │ in_progress  │──task_update({status:"pending"})──┘ (re-queue)
        └──────┬───────┘
               │ task_update({status:"completed"})
               ▼
         ┌───────────┐
         │ completed │ ── task_cleanup({olderThan}) ──► unlinked
         └───────────┘
               │ task_update({status:"deleted"})
               ▼
         ┌─────────┐
         │ deleted │ (terminal; removed by manual cleanup)
         └─────────┘
```

**Active** means `pending` or `in_progress` (`task_list` returns only these). **Terminal** means `completed` or `deleted` (filtered from listings; `task_cleanup` deletes only `completed`). Prompt-level invariant: exactly one `in_progress` task per agent at a time.

### Example record

```json
{
  "id": "T-3f2c8a90-1b2c-3d4e-8f90-a1b2c3d4e5f6",
  "subject": "Run integration tests",
  "description": "bun test after the auth refactor",
  "status": "pending",
  "activeForm": "Running integration tests",
  "blocks": [],
  "blockedBy": ["T-a1b2c3d4-..."],
  "owner": "morpheus",
  "metadata": { "planName": "refresh-token-rotation" },
  "threadID": "ses_9f8e7d6c...",
  "projectRoot": "/home/dev/opencode-matrixx-2",
  "generation": 0
}
```

## Persistence

### Layout

```text
# scope=project (default)
<project>/.matrixx/tasks/
  T-{uuid}.json
  .lock

# scope=global
~/.config/opencode/tasks/{sanitizedListId}/
  T-*.json
  .lock
```

`.matrixx/` is gitignored: project tasks stay local per clone. Never commit or delete the directory.

### Atomic write protocol

`writeJsonAtomic(path, data)`:

1. Serialize with `JSON.stringify(data, null, 2)`.
2. `writeFileSync(tmpPath, content)` where `tmpPath = path + ".tmp." + Date.now()`.
3. `renameSync(tmpPath, path)`, atomic on POSIX.
4. On failure, best-effort `unlinkSync(tmpPath)`; the caller surfaces `internal_error`.

Never `writeFileSync` directly to a `T-*.json` file.

### File locking

`acquireLock(dirPath)` serializes writers with a `.lock` file:

- **Create:** `writeFileSync(.lock, JSON.stringify({ id: uuid, timestamp: Date.now() }), { flag: "wx" })`. `EEXIST` means another writer holds the lock.
- **Stale eviction:** `STALE_LOCK_THRESHOLD_MS = 30000`. On `EEXIST`, the contender reads `.lock`; when `Date.now() - timestamp > 30s` (or the lock is unreadable), it unlinks and retries once. Deadlock from crashed agents is bounded at 30 seconds.
- **Release:** `release()` re-reads `.lock` and unlinks only when the stored `id` matches the holder's own `id`, so a slow holder never deletes a successor's lock. Releasing a failed acquisition is a no-op.
- **Retry:** `acquireLockWithRetry` (the `task_create` path) attempts up to 4 times with backoff sleeps of `15 * 2 ** attempt` ms (15, 30, 60), then returns `{ acquired: false }`. `task_update` uses single-attempt `acquireLock` and returns `{ error: "task_lock_unavailable" }` when contended; the caller retries.

Never delete `.lock` unconditionally, and do not lengthen the stale threshold without contention data.

### Legacy migration

`migrateLegacyTasksIfNeeded(config, directory)` runs on `task_create`/`task_list` when the project dir is empty or missing and the legacy global dir holds `T-*.json` files. It copies each missing file (never overwrites), logs `[task-storage] Migrated N legacy tasks from <legacy> to <project>`, and keeps the legacy files in place. One-way (global → project) and idempotent. Rollback: set `tasks.scope: "global"` in `matrixx.jsonc`.

## Tool API: Five Tools

Registration is in `src/plugin/tool/tool-catalog.ts` with conditional policy in `tool-policy.ts`; implementations in `src/tools/task/`.

| Tool | Behavior summary |
|------|------------------|
| `task_create` | Validate input → lazy legacy migration → `acquireLockWithRetry` → dedup scan → `T-{uuid}` with `status: "pending"`, `threadID = context.sessionID`, `projectRoot = ctx.directory` → validate full object → `writeJsonAtomic`. Returns `{ tasks: [...], errors: [...] }` always, including for a single task. Dedup: same trimmed `subject`, same `projectRoot`, status pending/in_progress, file mtime inside `DEDUP_WINDOW_MS` (10 minutes) returns `{ task: { id, subject }, deduplicated: true }` with no new file. |
| `task_get` | Validate `id` against `TASK_ID_PATTERN` → `readJsonSafe(path, TaskObjectSchema)` → `null` when missing or malformed (not an error). |
| `task_list` | `readdirSync` → keep `T-*.json` → parse, skip invalid → drop `completed`/`deleted` → resolve blockers (`blockedBy` filtered to unresolved; missing blocker files count as unresolved) → summaries plus the parallelism reminder. Declared arg: `parentID`. |
| `task_update` | Validate `id` → read file → apply patch: additive deps (`addBlocks`/`addBlockedBy` merge through `Set`, no full replace, no inline removal), metadata merge (a `null` value deletes the key), status transition → validate → atomic write. |
| `task_cleanup` | Keep only `status === "completed"` → when `olderThan` is set (`^(\d+)(d\|h\|m)$`, e.g. `"7d"`), keep only tasks older than the threshold via `getTaskTimestamp` (`time_updated ?? time_created ?? updatedAt ?? createdAt ?? timeUpdated ?? timeCreated`, coerced, falling back to `Date.now()`) → `unlinkSync` each, logging individual failures. Returns `{ deleted, remaining, deletedIds }`. |

**Error contract.** Tool errors return as `{ error, message? }` JSON, never thrown to the model. Hooks are the exception: `task-edit-guard` throws to stop raw edits.

| Code | Tool | Cause | Caller action |
|------|------|-------|---------------|
| `invalid_task_id` | `task_get`, `task_update` | `id` fails `TASK_ID_PATTERN` | Fix the ID |
| `task_not_found` | `task_update` | file missing | Check `task_list` |
| `task_lock_unavailable` | `task_create`, `task_update` | `.lock` held and not stale | Retry after backoff |
| `validation_error` / `invalid_arguments` | any | Zod parse fails (strict schemas) | Fix the payload |
| `internal_error` / `unknown_error` | `task_create`, `task_update`, `task_cleanup`, `task_get` | FS error, atomic-write failure, unexpected throw | Check `/tmp/matrixx.log` |

## Dependencies and Scheduling

- **Additive only.** There is no `removeBlockedBy` and no full replace. This is intentional to avoid races. To unblock a task, complete the blocker and let the `task_list` filter hide the dependency. To change deps, set them in `task_create`.
- **The unresolved filter is the scheduler.** Per active task, `task_list` maps `blockedBy = blockedBy.filter(id => tasksById[id]?.status !== "completed")`, keeping missing blocker files as unresolved. Wave planning reads exactly this field; changing it breaks scheduling.
- **Wave planning discipline.** Create independent tasks first (`blockedBy: []`). Set `blockedBy` only when the task truly needs the blocker's output. Keep chains short; every edge is a serialization point. Check `task_list` after each wave; `blockedBy: []` on a `pending` task means runnable now.
- **Delegation is native `subagent`.** The legacy `task` delegation tool is removed; its name resolves to a guard stub that redirects to `subagent`/`subagent_control` (`src/tools/removed-tools/`). Child sessions are depth-1 and async: completion arrives as an injected parent message, full transcript via `session_read`.

## Session Scoping and Liveness

`src/features/task-session-scope/` holds the kept helpers from the removed enforcer (`staleness.ts`, `todo.ts`, `ancestry.ts`, `session-task-pending.ts`).

- **Project-wide store, session-scoped reads.** The store is a union of all sessions' tasks. With `tasks.session_scoped: true` (default), read filters admit a task only when its `threadID` is the current session or a live subagent of it; orphaned tasks from dead sessions drop out. Pre-migration tasks without `threadID` are always included.
- **Durable ancestry.** `ancestry.ts` walks `parentID` ancestors up to `DEFAULT_ANCESTRY_DEPTH = 3` hops, so a grandchild's task still counts toward the background completion gate even when the intermediate session is gone. The walk stops on a cycle; only an in-scope ancestor admits a descendant, so an unrelated open task can never wedge a handle. The depth is fixed; no config key selects it.
- **Two staleness windows.** Continuation directives use `tasks.stale_after_hours` (default 24). Completion gates use `tasks.background_stale_after_hours` (default 2) because a missed nudge and a handle held `running` past its worker are different failures. An expanded-but-stale ancestor still drops out on the gate's own window.
- **Subtask rollup.** A task with `parentID` is a subtask. Subtasks whose parent is `completed`/`deleted` count as resolved (`dropSubtasksWithResolvedParent` in `todo.ts`, applied before session filtering). A parent with incomplete subtasks stays incomplete through its own status.

## Guards and Hooks

| Hook | Trigger | Behavior |
|------|---------|----------|
| `task-edit-guard` (`src/hooks/task-edit-guard/`) | `tool.execute.before`, unconditional | Blocks generic `Write`/`Edit` to `.matrixx/plans` and `.matrixx/tasks` paths, generic `Read` of `.matrixx/plans`, and bash `BLOCKED_PATTERNS` (`sed`, `python`, `echo`, `cat >`, `mv`, `rm`, `cp`, `tee`, `touch`, `truncate`, `printf`) scoped to those paths. Pure `grep` reads pass via the `isOnlyGrep` fast path. Throws the warning; never silent. |
| `task-resume-info` (`src/hooks/task-resume-info/`) | `tool.execute.after` for removed-tool guard outputs | Extracts the dead child's `session_id` and appends `to continue: subagent(agent="<original-agent>", sessionID="…")`. Always registered. |
| `task-notepad-writer` (`src/hooks/task-notepad-writer/`) | `task_create` / `task_update` | Writes per-task notepads under `.matrixx/notepads/`. Layout, bucket resolution, and scaffold: [Tasks and Plans](../guides/tasks-and-plans.md). |
| `task-continuation-enforcer` | removed | The idle re-prompt path is gone; helpers live on in `task-session-scope/`. The name is a retained deprecated literal and must not be reused. |

The legacy `task`, `Task`, `task_tool`, `background_output`, `background_cancel`, `background_revive`, and `background_wait_all` names resolve to guard stubs (`src/tools/removed-tools/`) whose messages redirect to the native equivalents.

## Interaction with Plans

Plan files and task files are separate stores with separate tools. Plans are human-readable intent edited only via `plan_*` tools; `T-*.json` rows are runtime state edited only via `task_*` tools.

- Plan progress counts column-0 checkbox boxes: numbered top-level boxes win when present; otherwise all top-level boxes count; indented boxes never count. Regexes live in `src/features/mission-state/constants.ts` behind `countPlanProgressFromContent` / `getPlanProgress`; never inline copies.
- **Task-to-plan auto-sync.** `task_update` (and `task_create`) run filtered auto-sync (`maybeSyncTaskToPlans` in `src/hooks/plan-persister/`) after the task lock is released, so a linked completed task flips its matching plan checkbox and the plan recounts. Unlinked or low-confidence updates are no-ops; task-to-plan linkage is a convention (via `metadata.planName`), not a foreign key.
- **Stale and archived plans.** Plans older than the shared `DEFAULT_STALE_AFTER_HOURS` (24) with no linked active tasks are stale candidates; archived plans live under `.matrixx/plans/_archive/` and drop out of listings and every `/start-work` bucket.

## Compatibility Notes

- **No `morpheus.tasks.enabled`.** The legacy `MorpheusTasksConfigSchema` has no `enabled` field and no longer needs one.
- **No dual-write todo sync.** Bulk Task→Todo mirroring (`syncAllTasksToTodos`, formerly `src/tools/task/todo-sync.ts`) was removed when the enforcers decoupled. Do not reintroduce dual-write without revisiting that rationale.
- **Bidirectional dep sync is gone.** The `delegate-task` tool and its `sync-task-deps.ts` helper were deleted with the native-`subagent` migration; dependency edges are convention only now.
- **Removed tools resolve to stubs.** Old names never vanish silently; each removed name redirects to its native equivalent.

## Engineering Guide

### Adding a field to `Task`

1. Add to `src/features/task-storage/types.ts` (`TaskSchema`, storage layer).
2. Add to `src/tools/task/types.ts` (`TaskObjectSchema`, API layer); keep both in sync.
3. Update `task_create` defaults and `task_update` apply logic when the field is mutable.
4. Update `task_list`/`task_get` return mapping when it should appear in summaries.
5. Run `bun run typecheck && bun run lint && bun test`.
6. Update this doc and the configuration reference when config-adjacent.

### Adding a tool or hook

- **Tool:** new file `src/tools/task/task-*.ts` + Zod input schema in `types.ts` + barrel in `index.ts` + registration in `src/plugin/tool/tool-catalog.ts` + hook wiring when needed + tests under `tests/` mirroring the `src/` path.
- **Hook:** new dir `src/hooks/<name>/` + entry in `HookNameSchema` (`src/config/schema/hooks.ts`) + factory `createXxxHook` + registration in the matching `src/plugin/hooks/create-*-hooks.ts` + `isTaskSystemEnabled` gate when task-related.

### Invariants to preserve

- Strict schemas on both layers; unknown keys rejected. Do not loosen.
- Additive deps only. No full replace, no inline removal.
- Atomic writes only (`writeJsonAtomic`). Never direct `writeFileSync` to a task file.
- `release()` checks holder `id` before unlink. Never delete `.lock` unconditionally. Stale threshold stays 30 s.
- One `in_progress` task per agent at a time (prompt invariant the filters assume).
- `task_list` must keep the unresolved-blocker filter; it is the scheduler.
- Session filters must never admit tasks owned by dead sessions; `tasks.session_scoped: false` is the only bypass.
- Gating always through `isTaskSystemEnabled` / `resolveTasksConfig`, never inline config reads.
- No bash edits of `.matrixx/tasks/` or `.matrixx/plans/`; `task-edit-guard` is the fence. Fix the work, never the fence.

### Testing

- Suites: `tests/tools/task/`, `tests/features/task-storage/`, `tests/features/task-session-scope/`, `tests/shared/task-system-gating.test.ts`.
- Files mirror the `src/` path; never co-locate tests under `src/`. BDD markers `//#given` `//#when` `//#then`.
- `bunfig.toml` preloads `tests/test-setup.ts`, which calls `_resetForTesting()` before each test.
- Tests using `mock.module()` are CI-isolated. Register them in `script/mock-heavy-list.txt` only (single source of truth; CI workflows and `script/run-ci.sh` read it).

## Related

- [Tasks and Plans](../guides/tasks-and-plans.md): user-facing guide to tasks, plans, handoff, notepads
- [Orchestration](../guides/orchestration.md): how Niobe drives waves through this store
- [Tools](../reference/tools.md): tool surface reference
- [Configuration](../reference/configuration.md): every `tasks.*` key and legacy fallback
- [Hooks](../reference/hooks.md): hook registration and `task-edit-guard` details
