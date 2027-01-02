# Hooks

> **Audience:** User

Hooks are lifecycle observers. Matrixx wires 58 live hooks into your OpenCode session: they guard tool calls, inject context, watch the context window, persist plans, and recover from errors. Most run silently; you notice them only when they block a call, add a nudge, or slow a write down.

A hook is not a command. Commands (see [Commands](commands.md)) run when you type a slash command; hooks run on their own triggers, on every matching tool call or session event.

The config schema (`HookNameSchema` in `src/config/schema/hooks.ts`) accepts 71 parseable names: the 58 live hooks, 12 deprecated no-op names kept so old configs still load, and 1 alias. To disable any of them, list it under `disabled_hooks` in `matrixx.jsonc` and restart OpenCode:

```jsonc
{
  "disabled_hooks": ["comment-checker"]
}
```

## Where hooks attach

| Attachment | When it runs | Typical work |
|---|---|---|
| `tool.execute.before` | Before every tool call | Guards block unsafe calls; mutators rewrite arguments |
| `tool.execute.after` | After every tool call | Truncate output, lint changed files, recover from errors |
| `chat.message` | On each user message | Detect keywords and secrets, run inline slash commands |
| `chat.params` | Per request | Model-specific reasoning effort |
| `experimental.chat.messages.transform` | Context assembly | Inject env context, validate message shape |
| `event` | Session lifecycle | Recovery, notifications, mission and plan bookkeeping |
| `experimental.session.compacting` | On compaction | Re-inject plan and background context |

The before-pipeline runs in three waves: read-only registration, blocking guards, then sequential mutators. The after-chain is a parallel lint/scan plus a sequential tail. The wiring details live in [Hook architecture](../internals/hooks-architecture.md); how the injected layers cooperate is covered in [Context management](../guides/context-management.md).

## Quick reference

### Context and compaction

| Hook | What it does |
|---|---|
| `context-window-monitor` | Token accounting with a headroom reminder, the early warning near 70% |
| `context-window-limit-recovery` | Recovers from provider token-limit errors when they are detected |
| `tool-output-truncator` | Truncates oversized tool outputs before they hit the context window |
| `compaction-context-injector` | Re-injects background context after compaction |
| `compress-watchdog` | Watches the compress trigger so keyword compression stays healthy |
| `dcp-nudge-sanitizer` | Caps sticky DCP nudge accumulation at roughly one per cycle |
| `env-context-injector` | Injects working-environment context into messages |
| `context-mode-enforcer` | Forces sandboxed `ctx_*` analysis over raw reads when enforcement is on |
| `hashline-read-enhancer` | Enriches reads with stable `LINE#ID` anchors for edits |
| `read-image-resizer` | Downscales images that would exceed token limits |

### Session and model behavior

| Hook | What it does |
|---|---|
| `session-recovery` | Recovers and re-prompts after recoverable session errors |
| `session-notification` | OS notification with sound when the agent goes idle |
| `auto-update-checker` | Checks for plugin updates on session start |
| `startup-toast` | Flag read by `auto-update-checker` to show a startup toast |
| `agent-usage-reminder` | Per-agent usage hints that correct tool misuse |
| `interactive-bash-session` | Tmux session bookkeeping after bash calls |
| `think-mode` | Scales the thinking budget per session |
| `thinking-block-validator` | Validates thinking-block shape before it reaches the model |
| `anthropic-effort` | Effort override for max model variants |
| `runtime-fallback` | Retries failed model calls on fallback models with cooldown |
| `session-memory` | Captures session context into the memory store for later recall |
| `design-intent-preserver` | Carries design intent across turns |

### Tool guards

| Hook | What it does |
|---|---|
| `env-file-write-guard` | Blocks writes to `.env` and credential files |
| `write-existing-file-guard` | Fails `Write` on existing files so `Edit` is used instead |
| `task-edit-guard` | Blocks raw file edits of `.matrixx/` plans and tasks; forces the plan and task tools |
| `oracle-md-only` | Keeps planner sessions from writing anything but markdown |
| `document-reader-guard` | Blocks generic reads of binary documents and points to `document_to_markdown` |
| `docs-lookup-guard` | Warns non-operator agents when a docs lookup comes back empty |
| `tool-pair-validator` | Validates tool-call pairing in the message stream |
| `non-interactive-env` | Prefixes bash commands with a non-interactive environment |
| `bash-file-read-guard` | Rewrites bash file reads into a nudge toward the `Read` tool |
| `rtk-bash-rewriter` | Rewrites bash into RTK-compressed equivalents when `rtk.enabled` |
| `silent-failure-guard` | Warns about silent-failure patterns in edited finance Python code |

### Security

| Hook | What it does |
|---|---|
| `secret-leak-guard` | Scans tool arguments with `gitleaks` and blocks calls that carry secrets |
| `input-secret-guard` | Blocks prompts containing deterministic secrets (blocklist), with allow-once/session overrides; heuristic findings are advisory only (toast + injected directive) and never block. Leading `<matrixx-skill-content>` blocks are scanned blocklist-only |

`load_skills` content is wrapped in `<matrixx-skill-content>...</matrixx-skill-content>` by `wrapSkillContent` (`src/shared/subagent/skill-block.ts`). Only leading `<matrixx-skill-content>` blocks and leading software-dev enforcement blocks are classified as skill text and scanned blocklist-only (warnlist/entropy skipped); the remaining user text gets the full scan. Unclosed or non-leading markers receive no exemption and get the full scan as user text.

### Tasks, plans, and recovery

| Hook | What it does |
|---|---|
| `task-resume-info` | Appends resume info for task and subagent sessions |
| `task-notepad-writer` | Writes a scaffolded notepad per task and stamps completion |
| `plan-persister` | Persists plan state on idle and rebuilds it after compaction |
| `stop-continuation-guard` | Cancels background work on stop and protects agents awaiting answers |
| `matrix-loop` | Tracks Matrix Loop start, cycles, and cancellation |
| `nudge-loop-breaker` | Breaks loops of repeated continuation nudges with a cooldown |
| `edit-error-recovery` | Injects corrective guidance after known Edit mistakes |
| `json-error-recovery` | Injects fix-up guidance on JSON parse errors |
| `empty-task-response-detector` | Warns when a subagent returns empty output |

### Orchestration and delegation

| Hook | What it does |
|---|---|
| `keyword-detector` | Detects mode keywords (redpill, search, analyze) and switches workflows |
| `domain-keyword-detector` | Surfaces matching skill hints for domain-specific keywords |
| `auto-slash-command` | Runs `/command` patterns found inline in messages |
| `category-skill-reminder` | Reminds orchestrators to delegate by category |
| `mouse-notepad` | Prepends the notepad directive to worker prompts |
| `start-work` | Boots mission state from redpill keywords, no explicit command needed |
| `niobe` | Keeps delegated workers inside mission scope and tracks the lifecycle |

### Quality and rules

| Hook | What it does |
|---|---|
| `quality-gate` | Pure non-blocking check; verification policy lives in the `quality-gate` skill |
| `comment-checker` | Scans changed files for AI-noise comments with ast-grep |
| `rules-injector` | Injects `.morpheus/rules` content when rule files match |
| `directory-agents-injector` | Injects `AGENTS.md` context (auto-disabled where OpenCode already does it) |

### Knowledge hub

| Hook | What it does |
|---|---|
| `knowledge-hub-guard` | Denies writes inside hub roots; approved writes go through `knowledge_hub_confirm` |
| `knowledge-hub-injector` | Injects hub context on session events |
| `knowledge-hub-search-nudge` | Nudges toward hub search instead of websearch when hubs are configured |

## Hooks and the commands they serve

Commands flip state; hooks keep enforcing it between calls. The pairs worth knowing:

| Command | Hook | How they interact |
|---|---|---|
| `/matrix-loop`, `/rp-loop`, `/cancel-loop` | `matrix-loop` | The commands start and cancel loops; the hook tracks cycles and detects loop prompts |
| `/stop-continuation` | `stop-continuation-guard` | The command sets stop state and cancels background work; the guard honors it afterwards |
| `/redpill`, `/end-redpill` | `keyword-detector` | The runtime toggles override what the keyword detector would trigger |
| `/start-work` | `start-work` | The hook can boot the same mission state from a keyword, with no command typed |
| Task tools | `task-notepad-writer` | Notepads are written when tasks are created and stamped when completed |
| Plan tools | `plan-persister` | Plans persist on idle and rehydrate after compaction |

## When a hook blocks you

| Symptom | Likely hook | Way out |
|---|---|---|
| `Write` fails on a file that already exists | `write-existing-file-guard` | Use `Edit` on the existing file instead |
| A write to `.env`, a plan file, or task JSON is denied | `env-file-write-guard`, `task-edit-guard` | Use the matching tool family (`envsitter_*`, `plan_*`, `task_*`) |
| A tool call is flagged for credentials | `secret-leak-guard` | Remove the secret from the arguments; never paste credentials |
| Your prompt was blocked | `input-secret-guard` | Remove the credential, or accept the allow-once/session override if offered; heuristic findings are advisory only and never block |
| Raw `grep`, `glob`, or `read` is blocked | `context-mode-enforcer` | Use the `ctx_*` tools, or turn off `context_mode` enforcement |
| A planner session cannot edit code | `oracle-md-only` | Finish planning, then execute as a worker agent |
| Tool output comes back shortened | `tool-output-truncator` | Expected behavior; raise the limits through the `experimental` truncation config |

Every block names its hook in the error message. To work without a given guard, disable it in config (see below) and restart.

## Disabling hooks

Set `disabled_hooks` in the project `matrixx.jsonc`, the user `~/.config/opencode/matrixx.jsonc`, or both; the lists merge by union. The set is read once at plugin load, so restart OpenCode after changing it.

```jsonc
{
  "disabled_hooks": ["comment-checker", "session-notification"],
  "experimental": {
    // wrap hook factories in try/catch (default true)
    "safe_hook_creation": true
  }
}
```

With `safe_hook_creation: true`, a failing hook factory is skipped instead of breaking startup. Disabling a hook removes its factory entirely; there is no per-call overhead left behind.

What disabling does not do:

- It is not per-session. The setting holds globally until you change it back.
- It only touches Matrixx hooks, not OpenCode's own plugin hooks.
- For most hooks it is the only off switch; a few need a config gate instead (next section).
Entries for removed hook names are dropped silently, so a typo or an old name never breaks startup.

## Hooks that idle without a gate

Some hooks are constructed but stay passive until a config key turns them on:

| Gate | Hook |
|---|---|
| `rtk.enabled` | `rtk-bash-rewriter` (also needs the binary present) |
| `context_mode` | `context-mode-enforcer` |
| `comment_checker` | `comment-checker` |
| `matrix_loop` | `matrix-loop` |
| `notification.force_enable` | `session-notification` |
| `experimental.hashline_edit` | `hashline-read-enhancer` |
| tasks and notepads | `task-notepad-writer` |

Check the factory in `src/hooks/<name>/` before assuming a hook costs anything; several are constructed once and do nothing until their condition holds.

## Deprecated names

The names below still parse in `disabled_hooks` so old configs keep loading, but no code runs for them. They disable nothing:

| Deprecated no-op |
|---|
| `todo-continuation-enforcer` |
| `compaction-todo-preserver` |
| `tasks-todowrite-disabler` |
| `task-notepad` |
| `task-continuation-enforcer` |
| `preemptive-compaction` |
| `background-notification` |
| `background-task-blocker` |
| `delegate-task-retry` |
| `subagent-block` |
| `unstable-agent-babysitter` (deprecated) |
| `webfetch-redirect-guard` |
| `anthropic-context-window-limit-recovery` |

The last row is not a no-op: `anthropic-context-window-limit-recovery` is an alias that maps to `context-window-limit-recovery`. Prefer the current name in new configs.

`webfetch-redirect-guard` is retired since v2.7: OpenCode removed the standalone `webfetch` tool, so there are no redirected webfetches left to guard. The name still parses so old configs keep loading; the entry is stripped with a warning.

## Performance notes

Dispatch overhead is small; cost concentrates in a few hooks that do real I/O:

- `secret-leak-guard` spawns the `gitleaks` binary on every tool call, which dwarfs the other before-side costs. Keep it unless your writes are trusted.
- `oracle-md-only`, `mouse-notepad`, and `niobe` resolve the session's agent through the SDK, with filesystem fallbacks.
- `comment-checker` (in-process scan) runs on the after-side of every write; the `quality-gate` hook is a pure no-op, with verification policy in the `quality-gate` skill.
No per-hook wall-clock instrumentation exists today, so treat this as a structural model, not a benchmark.

The shape of a write call, end to end:

```text
before waves: read-only registration, then blocking guards, then mutators
tool runs
after chain:  truncator, then parallel lint/scan, then the sequential tail
```

If writes feel slow, a minimal-write profile keeps the guards and drops the heavy tail:

```jsonc
{
  "disabled_hooks": [
    "oracle-md-only",
    "mouse-notepad",
    "niobe",
    "quality-gate",
    "comment-checker"
  ]
}
```

A stricter profile for measuring raw OpenCode overhead is in [Hook architecture](../internals/hooks-architecture.md). Never disable `secret-leak-guard` casually: it is the only hook standing between tool arguments and leaked credentials.

## Examples

**Quiet a chatty setup.** You run headless in CI and want no notifications or nags:

```jsonc
{
  "disabled_hooks": [
    "session-notification",
    "auto-update-checker",
    "startup-toast",
    "category-skill-reminder"
  ]
}
```

**Trust the project, keep the secrets checked.** Local repo, your own code, but the agent still touches tokens:

```jsonc
{
  "disabled_hooks": ["comment-checker", "quality-gate"]
  // secret-leak-guard and input-secret-guard stay on
}
```

**Project overrides user, by union.** The user config already disables `session-notification`; the project adds one more. Both end up disabled after a restart:

```jsonc
// ~/.config/opencode/matrixx.jsonc
{ "disabled_hooks": ["session-notification"] }

```

```jsonc
// .opencode/matrixx.jsonc (project)
{ "disabled_hooks": ["comment-checker"] }
```

**Disable a command the same way.** The identical pattern works for slash commands:

```jsonc
{
  "disabled_commands": ["academic-humanize"]
}
```

## Related

- [Configuration](configuration.md): every key mentioned here, with types and defaults
- [Context management](../guides/context-management.md): the layers these hooks inject into
- [Hook architecture](../internals/hooks-architecture.md): the wave model, dispatch wiring, and cost model
- [Orchestration](../guides/orchestration.md): the mission hooks (`niobe`, `start-work`, `matrix-loop`) in context
- [Tasks and plans](../guides/tasks-and-plans.md): the store behind `task-notepad-writer` and `plan-persister`
- [Agents](agents.md): which agent each hook is watching or steering
