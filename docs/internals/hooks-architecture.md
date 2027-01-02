# Hook Architecture

> **Audience:** Contributor

This page explains how Matrixx wires, dispatches, and gates hooks. It covers the path from plugin entry to a live hook callback, the five registration tiers, the V2 dispatch surface, the three-wave `tool.execute.before` pipeline, and the performance model contributors need before touching the hot path. For a per-hook reference with evidence links, read [docs/reference/hooks.md](../reference/hooks.md).

## Entry path: from plugin load to live hooks

OpenCode loads the default export of `src/index.ts` and validates it structurally as `{ id, setup }`. Nothing else is exported at runtime; types only. The `setup` function runs two domain functions from `src/plugin/setup-domains.ts`:

```text
OpenCode host loads dist/index.js
  |
  |  default export { id: "matrixx", setup }
  v
setup(ctx)                       src/index.ts
  |
  +-- setupDomains(ctx)          src/plugin/setup-domains.ts
  |     1. createNativePluginContext   in-process V2 context, no HTTP
  |     2. startTmuxCheck              tmux availability probe
  |     3. loadPluginConfig            user + project merge, Zod validation
  |     4. createFirstMessageVariantGate
  |     5. createDomainManagers        tmux / background / session managers
  |     6. setupToolsDomain            skill context, categories, tool catalog
  |     7. hook tiers (5 factories) + chat / tool / compaction wiring
  |     8. assemble the Hooks fragment
  |
  +-- registerDomains(...)       src/plugin/setup-domains/assemble.ts
        maps the fragment onto ctx.session, ctx.tool, ctx.event
```

The returned cleanup disposes registrations and resets session state. There is no bridge layer between the entry and the domains: V2 fragments are built directly.

## The five registration tiers

All factories live in `src/plugin/hooks/`. `setupDomains()` calls them in this order:

| Tier | Factory | Builds |
|---|---|---|
| Session | `create-session-hooks.ts` | prompt, guard, and lifecycle hooks: session recovery, compaction, matrix loop, notifications, effort, runtime fallback |
| Tool-guard | `create-tool-guard-hooks.ts` | the `tool.execute` hooks: guards, injectors, truncator, notepads |
| Transform | `create-transform-hooks.ts` | message-shape hooks: secret guard, keyword detector, validators, design intent |
| Continuation | `create-continuation-hooks.ts` | 6 entries: stop guard, compaction-context injector, nudge-loop breaker, niobe, plan persister, task-notepad writer |
| Skill | `create-skill-hooks.ts` | 2 entries: `category-skill-reminder`, `auto-slash-command` |

The old task-continuation enforcer is gone. An async subagent completion arrives as an injected message in the parent session instead; its shared helpers live on in `src/features/task-session-scope/` (`staleness.ts`, `todo.ts`). See [subagent-runtime.md](subagent-runtime.md).

### Safe creation

Every factory follows the same pattern (`src/shared/agent/safe-create-hook.ts`):

```ts
const hook = isHookEnabled("hook-name")
  ? safeCreateHook("hook-name", () => createHookFactory(ctx), { enabled: safeHookEnabled })
  : null;
```

Three things happen here:

1. `isHookEnabled` closes over the `disabled_hooks` set built once at plugin load from `src/index.ts`. Disabled hooks become `null`.
2. `safeCreateHook` wraps the factory in try/catch when `experimental.safe_hook_creation` is true (the default, `src/config/schema/experimental.ts`). A failing factory degrades to `null` instead of killing plugin load. Setting the flag to false runs raw factories: faster startup, louder failures.
3. Dispatch handlers call hooks through optional chaining, so a `null` costs nothing.

## V2 dispatch surface

`registerDomains()` (`src/plugin/setup-domains/assemble.ts`) registers six things on the V2 context. Each registration fans out to handler functions in `src/plugin/tool/`:

| V2 registration | assemble.ts line | Handler | What runs |
|---|---|---|---|
| `ctx.event.subscribe` | 180 | `createEventHandler` (`src/plugin/tool/event.ts`) | session lifecycle hooks (recovery, loop, notifications, niobe) |
| `ctx.session.hook("prompt")` | 192 | prompt wiring | first-message variant gate |
| `ctx.session.hook("context")` | 244 | message hooks (`src/plugin/message-hooks/`) | context injector, env-context injector, thinking-block validator, keyword detection |
| `ctx.session.hook("compaction")` | 273 | compaction wiring | `compaction-context-injector`, `plan-persister` rehydration |
| `ctx.tool.hook("execute.before")` | 296 | `createToolExecuteBeforeHandler` (`src/plugin/tool/tool-execute-before.ts`) | the 3-wave pipeline (next section) |
| `ctx.tool.hook("execute.after")` | 308 | `createToolExecuteAfterHandler` (`src/plugin/tool/tool-execute-after.ts`) | the post-tool chain (below) |

`chat.message` and `chat.params` handlers live behind the same wiring (`src/plugin/tool/chat-message.ts`, `src/plugin/tool/chat-params.ts`). `tool.definition` is a pass-through with no hook logic today.

## Hook name schema and deprecation

`HookNameSchema` (`src/config/schema/hooks.ts`) accepts exactly 71 names:

| Group | Count | Behavior |
|---|---|---|
| Live names | 58 | Normal gating via `disabled_hooks` |
| Alias | 1 | `anthropic-context-window-limit-recovery` transforms to `context-window-limit-recovery` |
| Retained no-ops | 12 | Parse for old configs, never dispatch: `todo-continuation-enforcer`, `compaction-todo-preserver`, `tasks-todowrite-disabler`, `task-notepad`, `task-continuation-enforcer`, `preemptive-compaction`, `background-notification`, `background-task-blocker`, `delegate-task-retry`, `subagent-block`, `unstable-agent-babysitter`, `webfetch-redirect-guard` (all deprecated) |

Deprecated entries are stripped by `HOOK_NAME_MAP` in `src/shared/migration/hook-names.ts`. That map sends 14 retired names to `null` (the 12 schema no-ops plus two deleted hooks, `failure-counter` and `hashline-edit-diff-enhancer`) and rewrites the alias, so existing `disabled_hooks` lists keep loading. Entries for deleted names are dropped silently by `migrateHookNames`.

One live name has no factory: `startup-toast` is a boolean flag read as `showStartupToast` by `auto-update-checker` (`src/plugin/hooks/create-session-hooks.ts:106`).

## `tool.execute.before`: the three-wave pipeline

Source: `src/plugin/tool/tool-execute-before.ts`. Hook references are bound once at handler creation to avoid per-call lookup cost. Waves run strictly in order; hooks inside waves 1 and 2 run concurrently.

```text
Wave 1  READ_ONLY   Promise.all (4)
        qualityGate | commentChecker | directoryAgentsInjector | rulesInjector
        (Map writes keyed by callID only)
Wave 2  BLOCKING    Promise.all, fail-fast (9)
        secretLeakGuard | envFileWriteGuard | writeExistingFileGuard
        taskEditGuard | knowledgeHubGuard | knowledgeHubSearchNudge
        docsLookupGuard | oracleMdOnly (blocking half) | contextModeEnforcer
        (first rejection aborts the tool call)
Wave 3  MUTATOR     sequential (7)
        rtkBashRewriter -> nonInteractiveEnv -> bashFileReadGuard
        -> oracleMdOnly (mutator half) -> mouseNotepad -> niobeHook
        -> softwareDevEnforcement
```

Counting rules, all verified in the handler source:

- Hot path: 21 dispatch sites over 20 unique hooks. `oracleMdOnly` runs twice, once per wave 2 and wave 3.
- Including the slash-command branch (`/matrix-loop`, `/rp-loop`, `/cancel-loop`, `/stop-continuation`, `/assembly`, `/redpill`, `/end-redpill`): 26 dispatches over 22 unique hooks per run.
- Between waves 3 and the slash branch, the handler runs the subagent policy for `subagent` tool calls: skill prepend, complexity rewrite, enforcement. See [subagent-runtime.md](subagent-runtime.md).

Order constraints that look arbitrary are not:

- Wave 3 is sequential because hooks mutate `output.args` and `output.message` in place. `nonInteractiveEnv` rewrites `output.args.command` first; `softwareDevEnforcement` prepends last so its reminder sits outermost, closest to the model. Parallelizing would let prompt-prefix writes stomp each other and reorder the niobe reminder.
- Wave 2 mutators can set `output.message`; wave 3 assigns can clobber it. The handler captures the pre-wave-3 message and merges it back if wave 3 did not preserve it.

## `tool.execute.after`: mostly sequential

Source: `src/plugin/tool/tool-execute-after.ts`. 19 dispatch sites over 19 unique hooks:

```text
toolOutputTruncator (always first, isolated)
qualityGate (isolated; Biome)
then the chain in source order, consecutive observers grouped into waves:
  contextWindowMonitor | commentChecker | directoryAgentsInjector | rulesInjector
  emptyTaskResponseDetector
  agentUsageReminder | categorySkillReminder | interactiveBashSession | editErrorRecovery
  niobeHook -> taskResumeInfo -> taskNotepadWriter -> hashlineReadEnhancer
  jsonErrorRecovery | readImageResizer | silentFailureGuard
  sessionMemory
```

Cost asymmetry between the two tool events is deliberate:

- `qualityGate` and `commentChecker` are cheap in `before` (register a Map entry) and expensive in `after` (Biome run, in-process `scanSources`).
- `directoryAgentsInjector` and `rulesInjector` are no-ops in `before` and do real work in `after`.
- `preemptive-compaction` is deleted; its name only parses as a no-op.

## Prompt, message, and session triggers

Hooks that do not run on `tool.execute.*` attach to chat and session events. The main ones:

| Hook | Trigger | Purpose |
|---|---|---|
| `input-secret-guard` | `chat.message` | blocks prompts containing deterministic secrets (blocklist), with allow-once/session overrides; heuristic findings are advisory only and never block; leading `<matrixx-skill-content>` blocks are scanned blocklist-only |
| `keyword-detector` | `chat.message` | routes terse intents (redpill, search, analyze) into workflows |
| `auto-slash-command` | `chat.message` | runs `/command` patterns inline |
| `start-work` | `chat.message`, conditional | bootstraps orchestration state |
| `stop-continuation-guard` | `chat.message` + `event` | cancels background work on stop without killing in-flight agents that asked a question |
| `anthropic-effort` | `chat.params` | effort override for max variants |
| `context-window-limit-recovery` | `event` (error/idle/updated) | reactive recovery from token-limit errors, after monitor and compaction |
| `session-recovery` | `event` session.error | re-prompt after recoverable errors |
| `auto-update-checker` | `event` session.created | update check and startup toast |
| `niobe` | `event` via `.handler` | orchestration lifecycle (error/idle/compact/delete) |
| `plan-persister` | `event` + compacting | persists plan state, rebuilds context after compaction |

`think-mode`, `matrix-loop`, `session-notification`, and the per-session cleanup calls for `context-window-monitor`, `directory-agents-injector`, `rules-injector`, `agent-usage-reminder`, `category-skill-reminder`, and `interactive-bash-session` also run on `event`. The full table with file:line evidence lives in [docs/reference/hooks.md](../reference/hooks.md).

**Skill content classification.** `input-secret-guard` recognizes `<matrixx-skill-content>...</matrixx-skill-content>` (exported as `SKILL_CONTENT_OPEN_TAG` / `SKILL_CONTENT_CLOSE_TAG` from `src/shared/subagent/skill-block.ts`), which `wrapSkillContent` emits around prepended skill content. Only leading `<matrixx-skill-content>` blocks and leading software-dev enforcement `<system-reminder>` blocks are classified as skill text and scanned blocklist-only (warnlist/entropy skipped); the remaining user text receives the full scan. Unclosed or non-leading markers receive no exemption and get the full scan as user text.

## Enabling, disabling, and gating

`disabled_hooks` lives in project `.opencode/matrixx.json(c)` or user `~/.config/opencode/matrixx.json(c)`. It is evaluated at plugin init, not per call, so restart OpenCode after changing it.

```jsonc
{
  "disabled_hooks": ["comment-checker"],
  "experimental": {
    "safe_hook_creation": true
  }
}
```

Schema: `disabled_hooks: z.array(HookNameSchema).optional()` (`src/config/schema/matrixx-config.ts:53`). Project and user lists merge by union (`src/plugin-config.ts:155-176`). Every config key lives in [docs/reference/configuration.md](../reference/configuration.md).

Some hooks are constructed but idle until a separate gate turns on:

| Gate | Effect |
|---|---|
| `experimental.hashline_edit` | hashline enhancers pass through when false |
| `rtk.enabled` | `rtk-bash-rewriter` constructed only when true |
| `comment_checker`, `matrix_loop`, `context_mode`, `notification.force_enable` | per-feature config consumed by the matching hook |
| `tasks.enabled` | retained-deprecated, always resolves true; the enforcer it used to select is gone |

`directory-agents-injector` auto-disables on OpenCode versions with native AGENTS injection. `task-resume-info` has no gate besides `disabled_hooks`. Check the factory before assuming a hook is free.

### Profiles

Minimal-write profile: keeps guards, drops network and heavy `after` work.

```jsonc
{ "disabled_hooks": ["secret-leak-guard", "oracle-md-only", "mouse-notepad", "niobe", "quality-gate", "comment-checker"] }
```

Keep `secret-leak-guard` unless writes are trusted. It is the single biggest `before` latency source: a `gitleaks` subprocess spawn per tool call.

Nuclear debug profile, for measuring raw OpenCode overhead:

```jsonc
{ "disabled_hooks": ["secret-leak-guard", "oracle-md-only", "mouse-notepad", "niobe", "quality-gate", "comment-checker", "context-mode-enforcer", "task-edit-guard", "rules-injector", "directory-agents-injector"] }
```

## Performance model

Why `write` feels slow. Per-call cost, structurally (no measured per-hook timings exist, so treat the shape, not the numbers):

```text
OpenCode dispatch
+ before: max(Wave 1) + max(Wave 2, incl. gitleaks spawn + existsSync + oracle network)
        + sum(Wave 3 sequential mutators)
+ the tool execution itself
+ after:  toolOutputTruncator + max(qualityGate Biome, 18 sequential awaits)
```

Where the cost actually concentrates:

1. Dispatch overhead itself is awaits and Map writes. The real cost is I/O: `secretLeakGuard` spawning `gitleaks` per tool call dwarfs every other `before` cost combined.
2. `oracleMdOnly`, `mouseNotepad`, and `niobeHook` do SDK HTTP calls (`getAgentFromSession` / `isCallerOrchestrator`) with filesystem fallback scans on the critical path, and `oracleMdOnly` runs twice per call.
3. `after` is the longer tail: 18 sequential awaits plus Biome plus the comment scan. `qualityGate` runs parallel for exactly this reason.
4. Even no-op hooks cost one microtask hop each. Only `disabled_hooks` removes them.
5. Wave 3 must stay sequential. Mutation order is semantics, not an implementation detail.

## Measuring hook cost

No per-hook wall-clock instrumentation ships today. Known state:

- `src/plugin/tool/tool-execute-before.bench.ts` runs with `bun test` and is skipped by CI test sweeps by name. It encodes an older wave shape; update its waves to the current 26-dispatch shape before trusting its numbers.
- `src/plugin/hook-mutation-classification.md` audits each `before` hook for mutate, throw, and I/O behavior with file:line evidence. It predates `taskEditGuard`, `contextModeEnforcer`, and `rtkBashRewriter`, so treat it as evidence for the hooks it covers, not as a current inventory.
- To get real timings: wrap dispatch calls in `tool-execute-before.ts` / `tool-execute-after.ts` with `performance.now()` deltas, log through `src/shared/runtime/logger.ts` (lands in `/tmp/matrixx.log`), and gate behind an experimental flag. Suggested ablation on a fixed fixture of 50 new `write` plus 50 `edit` calls: all-on, minimal-write profile, nuclear profile, and single-hook toggles for `secret-leak-guard`, `oracle-md-only`, and `quality-gate`. Keep raw logs out of git; commit only summaries.

## Guidance for contributors

1. Never put heavy work in `tool.execute.before`. It runs on every tool call. This is also an anti-pattern rule in `src/hooks/AGENTS.md`.
2. Keep the three-wave shape. Do not parallelize wave 3.
3. No network or subprocess on the hot path without a cache. If your hook must spawn a process, gate it to the tools that need it.
4. Do not add sequential `after` hooks without a parallelization review.
5. Update `HookNameSchema` and the per-hook reference in [docs/reference/hooks.md](../reference/hooks.md) together. A hook name that parses but dispatches nothing is a bug in the docs at best, in the config at worst.
6. Measure before optimizing. The profiles above exist so you can ablate.

## Related

- [docs/reference/hooks.md](../reference/hooks.md): per-hook reference with evidence links
- [docs/reference/agents.md](../reference/agents.md): agent registry and how hooks see agents
- [docs/guides/orchestration.md](../guides/orchestration.md): orchestration layers that drive niobe and loop hooks
- [subagent-runtime.md](subagent-runtime.md): the subagent policy that runs inside `tool.execute.before`
- [task-storage.md](task-storage.md): the task store that `task-edit-guard` protects
- [docs/reference/configuration.md](../reference/configuration.md): every config key, including `disabled_hooks`
