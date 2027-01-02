# Subagent Runtime

> **Audience:** Contributor

This page documents how delegation actually runs: the native `subagent` spawn model, the depth cap that keeps children from delegating, the worker categories, the spawn policy pipeline that rewrites `subagent` calls before they execute, and the session-scope machinery that lets parents absorb child work. For orchestration practice (who delegates to whom, and when), read [docs/guides/orchestration.md](../guides/orchestration.md).

## The native spawn model

Delegation uses OpenCode's native background subagents. There is no Matrixx queue, poller, or background manager layer on top of it.

```text
parent session                    child session
-------------                     -------------
subagent(agent, description,
         prompt, load_skills)
  |  policy rewrites args (below)
  |  spawn
  |---------------------------->  child starts as its own session
  |                               returns sessionID immediately
  | ... parent keeps working ...
  |                               child finishes
  |  completion message injected  |
  |<------------------------------|
  |  absorb with session_read()   |
```

The call surface:

| Call | Purpose |
|---|---|
| `subagent(agent=..., description=..., prompt=..., load_skills=[...])` | spawns a background child session, returns its `sessionID` right away |
| `subagent(sessionID=...)` | re-calls with an existing child `sessionID` to continue that child |
| `subagent_control(action="wait", session_id=..., timeout=...)` | bounded gate for one session; never a collection mechanism |
| `subagent_control(action="cancel", session_id=...)` | cancels a running child |
| `session_read(session_id=...)` | reads the child transcript |

Completion messages arrive automatically when a child goes idle. The orchestrator absorbs each child's output with `session_read`. Because spawn is async by default, a parent that keeps working instead of blocking is the normal case; `wait` exists for the moments where ordering genuinely matters.

Background is the only mode. Legacy background-mode arguments are stripped from the call with a log line (`stripBackgroundArgs` in `src/plugin/tool/subagent-policy/background-strip.ts`), so old prompts that asked a child to run in the background keep working while behaving the new way.

## Host behaviors around background work (OpenCode v2.7)

Four host-level details from the OpenCode v2.7 release notes complement the spawn model:

- **Turn completion waits for children.** The host reports a turn only after pending background work settles. A parent never needs a `wait` barrier just to hand control back; absorb completions as they arrive and report. `wait` stays for ordering dependencies only (see [Parallelism discipline](#parallelism-discipline)).
- **Compaction checkpoints carry host sections.** The host's own compaction checkpoint includes `<subagents>` and `<background-work>` sections. The Matrixx `compaction-context-injector` prompt tells the summarizer not to duplicate or restate those host sections, so child state survives compaction once instead of twice.
- **Shell rewrites keep sibling arguments.** `non-interactive-env` and `rtk-bash-rewriter` touch only the command string, so host parameters like `persistent: true` survive a rewrite untouched.
- **Code Mode shell has a hard ceiling.** A shell call inside Code Mode defaults to a 600-second timeout; past the timeout the whole process tree is cancelled through an `AbortSignal`. Long work belongs in a background subagent, not one long shell call.

## Depth cap and child tooling

Delegation is capped at one level by static agent permissions, not a runtime depth module. Every `mouse-*` worker denies `subagent` and `task` in its own permissions (`src/agents/definitions/mouse/agent.ts`; `src/plugin/handlers/tool-config-handler.ts` fills the same denies for `mouse` and all 8 workers), and the read-only agents deny `edit`, `task`, and `subagent` in their definitions. `trinity`, `merovingian`, and `sentinel` additionally deny `execute` and `opencode_api`; `operator` and `seraph` allow `execute` and `webfetch` (Code Mode web fetch) while denying `opencode_api`; `smith` stays byte-frozen and receives its `execute` deny from `tool-config-handler.ts` (with the baseline `opencode_api` deny). A child therefore never receives a delegation-capable tool and cannot spawn grandchildren. The durable parentID walk described later covers the on-disk side for task scope.

The 8 `mouse-*` workers are the depth-1 leaves. Their prompts embed this contract directly (`src/agents/definitions/mouse-subagents.ts`, `buildWorkerPrompt`):

```text
<Nested_Delegation>
You are a depth-1 child session. The runtime caps delegation at one level and
grants child sessions no delegation tools, so you must NOT spawn subagents.
You still own the task-store records for the work you run: break work down with
task_create/task_update and complete it yourself.
</Nested_Delegation>
```

### What a worker session gets

Every `mouse-*` worker is assembled by one factory, `createFactory(category)` in `src/agents/definitions/mouse-subagents.ts`:

- Mode `subagent`, temperature 0.1 (`MOUSE_DEFAULTS` in `src/agents/definitions/mouse/agent.ts`).
- Prompt = base Mouse prompt, then the `<Nested_Delegation>` block above, then the category's `<Category_Context>` append (from `CATEGORY_PROMPT_APPENDS` in `src/shared/subagent/delegation-constants.ts`), then a todo-discipline section.
- The base prompt is model-aware: `getMousePromptSource` picks among five variants keyed by model family, `default` (Claude and others), `gpt`, `deepseek`, `mimo`, and `qwen`.
- The model itself is resolved per spawn by the complexity rewrite (next section), not fixed per category.

Two core agents sit outside the delegation flow entirely:

- **Niobe** (`src/agents/definitions/niobe/`, mode `primary`) is the orchestrator. It never writes code itself; it is reached by starting work (`/start-work`), not by delegating to it. Plan reading, task extraction, progress counting, and wave analysis are Niobe-owned and must never be delegated to a child.
- **Oracle** is excluded from `agentSources` in `src/agents/registry/index.ts` and built dynamically by `buildOracleAgentConfig()`. It plans; it is not a spawn target from the worker pool.

## Worker categories

Categories map intent to a worker agent. Eight categories exist, one worker each (`src/agents/definitions/mouse-subagents.ts`, ids `mouse-<category>`):

| Category | Agent id | Intent | Baseline complexity |
|---|---|---|---|
| `bullet-time` | `mouse-bullet-time` | trivial work: single file changes, typo fixes, simple modifications | 1 |
| `blue-pill` | `mouse-blue-pill` | misc tasks that need low effort | 2 |
| `construct` | `mouse-construct` | frontend, UI/UX, styling | 3 |
| `transmission` | `mouse-transmission` | documentation and prose | 3 |
| `glitch` | `mouse-glitch` | unconventional creative problem solving | 3 |
| `source` | `mouse-source` | genuinely hard, logic-heavy tasks | 4 |
| `rabbit-hole` | `mouse-rabbit-hole` | autonomous research and deep understanding | 4 |
| `the-one` | `mouse-the-one` | misc tasks that need high effort | 4 |

The baseline column is `CATEGORY_BASELINE` from `src/shared/subagent/complexity-scorer.ts`; it seeds scoring when no keyword signal overrides it. Categories describe intent, not models. The model a worker gets is a routing decision layered on top, described next.

## The spawn policy pipeline

Matrixx does not execute `subagent` calls itself. The native tool runs, but before it does, the `tool.execute.before` handler applies a policy pass to every `subagent` call. The pass sits in wave 3 of the before-pipeline, after `niobeHook` and before `softwareDevEnforcement`, so the enforcement reminder stays outermost (`src/plugin/tool/tool-execute-before.ts`).

```text
applySubagentPolicy(input, output, deps)     src/plugin/tool/subagent-policy/index.ts
  |
  +-- 1. stripBackgroundArgs     deletes legacy background-mode
  |                              keys; async-with-completion-message is the only
  |                              mode now
  +-- 2. applySkillPrepend       reads load_skills, resolves each built-in skill's
  |                              content, prepends it to the prompt; deletes the
  |                              load_skills key; a non-string-array throws
  +-- 3. applyComplexityRewrite  may rewrite args.model (mouse-* only, new spawns)
  +-- 4. applySubagentEnforcement  may prepend a <system-reminder> to the prompt
  |                                (code-writing categories only)
  v
native spawn proceeds with the rewritten args
```

### Skill resolution

`applySkillPrepend` delegates to `resolveSkillContent` (`src/shared/subagent/skill-resolver.ts`):

- The resolver rebuilds the built-in skill list per call, honoring the `browserProvider` and `disabledSkills` options.
- `matrixx-self-config` is opt-in: it loads on explicit request even when disabled elsewhere.
- A requested name that matches no built-in skill aborts the policy pass with an error listing the available names. Nothing half-spawns.
- On success, the matched skills' templates are joined and wrapped in `<matrixx-skill-content>...</matrixx-skill-content>` by `wrapSkillContent` (`src/shared/subagent/skill-block.ts`) before prepending to the prompt. Passing `load_skills=[]` is intentional for pure prose tasks, not an omission.
- On `chat.message`, `input-secret-guard` treats only leading `<matrixx-skill-content>` blocks (and leading software-dev enforcement blocks) as skill text and scans them blocklist-only; warnlist heuristics inside skill templates are skipped, the remaining user text gets the full scan, and unclosed or non-leading markers receive no exemption and get the full scan as user text.

### Complexity rewrite

`applyComplexityRewrite` (`src/plugin/tool/subagent-policy/complexity-rewrite.ts`) routes task complexity to a model:

- Applies only to `mouse-*` agents, and only to new spawns. An explicit `sessionID` argument (a continuation call) is left untouched.
- The `complexity` argument accepts 1 through 5 or `"auto"`; anything else throws. When absent or `"auto"`, `autoScoreComplexity` scores the call.
- `resolveComplexityModel` (`src/shared/subagent/complexity-constants.ts`) is config-driven with no built-in literals. The downgrade map is `userDowngrades ?? config.complexityDowngrades?.[category] ?? {}`, keyed by level. Only levels 1 and 2 are downgradable (`isDowngradable`); a level with no entry keeps the original model.
- The base model comes from the explicit `args.model`, or from `defaultModelForAgent` in `wiring.ts`, which resolves through the user's `agents.<id>.model`, `modelRequirements`, and `global_model`. There is no blind `chain[0]` fallback: injecting an unconfirmed model as an explicit spawn input hard-fails with "Model unavailable" in environments where hardcoded chains are not servable. Omitting the model lets OpenCode fall back to the agent or session default.

The scorer works in a fixed order:

1. Start at the category baseline (3 for unknown categories).
2. Keyword analysis overrides it. Architectural keywords force level 5 and complex keywords force 4. Trivial and simple keywords downgrade to 1 and 2, but only when no complex or architectural keyword is present in the same call.
3. A skills signal applies: 6 or more loaded skills push the minimum to level 4, 4 or more to level 3.
4. The result is clamped to the 1 through 5 range.

Config keys, both optional: top-level `complexityDowngrades` and per-category `categories.<name>.complexity_downgrades`. Level meanings from `src/shared/subagent/complexity-types.ts`: 1 trivial, 2 simple, 3 standard, 4 complex, 5 architectural.

### Enforcement

`applySubagentEnforcement` (`src/plugin/tool/subagent-policy/enforcement.ts`) prepends a `<system-reminder>` with software-dev enforcement content. It fires only when the category counts as code-writing (`isCodeWritingCategory`, currently `source` only), the prompt does not already carry the enforcement marker, and `isCodeWritingPrompt` matches. Everything else passes through untouched.

### Continuation calls

The policy pass runs on every `subagent` call, continuations included, but the four steps do not treat them the same. Skill prepending still applies to the follow-up prompt you send with `sessionID`. Enforcement stays idempotent through the marker check, so a reminder is never doubled. The complexity rewrite alone steps aside: it only tunes the model of a fresh spawn.

### Where policy deps come from

`buildSubagentPolicyDeps` (`src/plugin/tool/subagent-policy/wiring.ts`) builds the rewrite dependencies from plugin config at wiring time: top-level `complexityDowngrades`, per-category `complexity_downgrades` entries lifted from `pluginConfig.categories`, and a `defaultModelFor` closure that resolves each agent's model from `agents.<id>.model`, `modelRequirements`, and `global_model`. A spawn without an explicit `model` argument and without any resolved override simply omits the model and inherits the session default.

## Session scope

Two layers track which tasks belong to which session. Neither is a delegation mechanism; both feed completion gates and continuation nudges.

### In-memory registry

`src/features/session-state/` keeps process-local state: a `subagentSessions` set and a parent map in `parent-registry.ts`, both keyed by `ses_` ids, which are globally unique across project directories. `registerSubagentSession` / `unregisterSubagentSession` maintain them as children start and end; `getSubagentSessionIDs(parent)` returns live children only. This layer dies with the process.

### Durable ancestry

`src/features/task-session-scope/ancestry.ts` is the on-disk backstop. It walks `TaskObject.parentID` upward so work delegated to a child, or a grandchild, stays visible to a completion gate:

- `DEFAULT_ANCESTRY_DEPTH = 3`: candidate, parent, grandparent, great-grandparent. Beyond that, a task is not admitted.
- Fail-soft twice over: an unresolvable parent stops that walk without admitting the task, and an unexpected exception returns the un-walked set. A stuck `false` costs a lost nudge; a stuck `true` would be a livelock.
- `TaskObject.owner` is deliberately not a scope signal. It is an arbitrary string with no referential integrity.

### The session query contract

Both layers meet in `src/features/task-session-scope/session-task-pending.ts`, which answers whether open work exists for one session:

- Fail-open by contract. Every failure mode resolves to "no pending work": a missing directory, an unparseable file, an unexpected exception. Nothing in the module throws outward, because the predicate feeds completion gates where a stuck `true` is a livelock and a stuck `false` is a harmless lost nudge.
- Strict scope. A task counts only when its `threadID` matches the queried session or an explicitly listed subagent id. `TaskObjectSchema.threadID` is required, so an unattributed task fails validation and is skipped. Unscoped tasks are structurally invisible here and cannot block every session.
- Delegated work is recorded under the worker's `threadID`, so the strict match alone would let a parent finish while its child's work is open. The kept set is therefore expanded upward by `expandByParentAncestry` and unioned with the live registry's ids.
- `excludeStale` defaults to true, so a worker that died cannot hold a pending handle forever. `staleAfterMs` overrides the config window per query; background completion gates pass the shorter window while continuation nudges keep the 24-hour default.

### Staleness and incomplete helpers

Two small modules shared with the removed continuation enforcer:

- `staleness.ts`: resolves `tasks.stale_after_hours` (default 24h, file mtime basis) and `tasks.background_stale_after_hours` (default 2h, the shorter window used when a stale task is blocking a background handle rather than just delaying a nudge).
- `todo.ts`: `getIncompleteTasks` returns tasks that are `pending` or `in_progress` with no unmet `blockedBy` dependencies.

The task store underneath is documented in [task-storage.md](task-storage.md).

## Parallelism discipline

The runtime makes parallel delegation cheap, so the discipline is about the caller:

1. Fire independent children in one turn, not one after another. Sequential `subagent()` calls on independent work waste the async model.
2. Absorb completions as they arrive. Each child going idle injects a message; read it with `session_read` and fold results in.
3. Do not use `subagent_control(action="wait")` as a barrier across children. It gates one `session_id` with an explicit timeout, by design.
4. For dependent work, wait for the completion you need, then spawn the next stage. Do not pre-spawn and hope.

## Failure modes

| Situation | What happens | Where |
|---|---|---|
| Unknown skill in `load_skills` | Policy pass throws with the list of available skill names; nothing spawns | `skill-resolver.ts` |
| `complexity` outside 1-5 and not `"auto"` | Throws before spawn | `complexity-rewrite.ts` |
| Downgrade model not servable | Never proposed: unresolvable models are omitted so OpenCode falls back to the session default | `wiring.ts` |
| Child session dies mid-task | Stale exclusion drops its pending tasks after the configured window | `staleness.ts`, `session-task-pending.ts` |
| Completion gate reads unreadable task files | Fail-open: resolves to no pending work | `session-task-pending.ts` |
| Child tries to delegate | Denied: static permissions deny `subagent` and `task` on every `mouse-*` worker and the six read-only agents | `src/agents/definitions/mouse/agent.ts`, `src/plugin/handlers/tool-config-handler.ts` |

## Example: one spawn, end to end

A parent delegates UI work:

```text
subagent(
  agent = "mouse-construct",
  description = "UI work",
  prompt = "...",
  load_skills = ["frontend-ui-ux"],
)
```

What happens before the spawn:

1. The `tool.execute.before` handler sees `input.tool === "subagent"` and calls `applySubagentPolicy`.
2. `stripBackgroundArgs` finds no legacy keys and does nothing.
3. `applySkillPrepend` resolves `frontend-ui-ux`, prepends its content to the prompt, and removes `load_skills` from the args.
4. `applyComplexityRewrite` sees a `mouse-*` agent and no `sessionID`. No explicit complexity was passed, so `autoScoreComplexity` scores it; "construct" has baseline 3, which is not downgradable, so the model stays as resolved.
5. `applySubagentEnforcement` skips it: `construct` is not a code-writing category under the current rule.
6. The native tool spawns `mouse-construct` and returns a `sessionID` immediately.

When the child goes idle, a completion message lands in the parent and the parent reads the transcript with `session_read(session_id=...)`. The child owned its own `task_*` records throughout; it never had a delegation tool to hand work to.

## Verify these claims

Everything on this page traces to source. Quick checks:

```bash
rg -n "BLOCKED_ACTIONS|mouseWorkerPermissions" src/agents/definitions/mouse/agent.ts src/plugin/handlers/tool-config-handler.ts
rg -n "MOUSE_SUBAGENT_CATEGORIES" src/agents/definitions/mouse-subagents.ts
rg -n "CATEGORY_BASELINE" src/shared/subagent/complexity-scorer.ts
rg -n "isCodeWritingCategory" src/shared/subagent/delegation-constants.ts
rg -n "applySubagentPolicy" src/plugin/tool/tool-execute-before.ts
rg -n "DEFAULT_ANCESTRY_DEPTH" src/features/task-session-scope/ancestry.ts
```

The policy pipeline is small enough to read in one sitting: `src/plugin/tool/subagent-policy/` is seven files, each with one concern (`index.ts`, `background-strip.ts`, `skill-prepend.ts`, `complexity-rewrite.ts`, `enforcement.ts`, `wiring.ts`).

## Related

- [docs/reference/agents.md](../reference/agents.md): the 13 core agents and 8 mouse workers
- [docs/reference/hooks.md](../reference/hooks.md): where the spawn policy sits in the before-pipeline
- [docs/guides/orchestration.md](../guides/orchestration.md): planning, execution, and worker layers in practice
- [task-storage.md](task-storage.md): the task store children own records in
- [docs/reference/configuration.md](../reference/configuration.md): `complexityDowngrades` and category config
