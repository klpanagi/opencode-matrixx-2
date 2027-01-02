# Matrixx Configuration

> **Audience:** Operator

This page is the schema reference for `matrixx.json(c)`: every top-level key, its type, and its default. All keys are validated by the Zod schemas in `src/config/schema/` (root composition: `src/config/schema/matrixx-config.ts`). Unknown keys are ignored; a section that fails validation is skipped with a warning instead of breaking the session.

For a copy-paste starting point, see [`matrixx.example.jsonc`](../../matrixx.example.jsonc) in the repository root: an exhaustive, commented example covering every key. For machine validation, point `$schema` at the published schema:

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json"
}
```

External services the plugin can use (DCP, RTK, context-mode, memory backends, `uvx`, tmux, browser CLIs) are covered in [External dependencies](../getting-started/external-dependencies.md). For the full context architecture behind `context_mode`, `dcp`, `rtk`, `headroom` and `memory`, see [Context management](../guides/context-management.md).

## File locations

Matrixx reads one user config and one project config, both optional:

| Scope | Path | Notes |
|-------|------|-------|
| Project | `.opencode/matrixx.jsonc` or `.opencode/matrixx.json` | Relative to the project root. `.jsonc` wins when both exist. |
| User | `~/.config/opencode/matrixx.jsonc` or `.json` | `.jsonc` wins when both exist. On Windows, `%APPDATA%\opencode\` is also probed. |
| Override | `OPENCODE_CONFIG_DIR` | Environment variable that replaces the user config directory. Useful for profile isolation. |

Both files support JSONC: line comments (`//`), block comments (`/* */`) and trailing commas. Parsing goes through `jsonc-parser` (`src/shared/text/jsonc-parser.ts`), never raw `JSON.parse`.

## Precedence

Resolution order, from lowest to highest:

1. **Schema defaults.** Every key is optional; defaults are filled at parse time.
2. **User config** (`~/.config/opencode/matrixx.json(c)`).
3. **Project config** (`.opencode/matrixx.json(c)`), merged over the user config. Project values win.
4. **External pointer files.** `agents_file` (default sibling `matrixx.agents.jsonc`) and `model_presets_file` (default sibling `matrixx.presets.jsonc`) are loaded relative to the config file that declares them, then deep-merged per name; inline `agents` / `categories` / `model_presets` entries override file entries of the same name.

Two validation rules apply after the merge:

- Every configured agent or category that is not `disabled` must resolve to a model, either its own `model` or `global_model`. An unresolvable entry raises a config error at startup.
- Legacy keys still parse but are ignored or act as fallbacks; see [Migration notes](#migration-notes).

## Key map

Every top-level key, grouped by where it is documented below:

| Group | Keys |
|-------|------|
| Model routing | `global_model`, `model_presets`, `active_preset`, `model_presets_file`, `default_run_agent`, `modelRequirements`, `complexityDowngrades` |
| Agents and categories | `agents_file`, `agents` (deprecated), `categories` (deprecated), `agent_definitions`, `morpheus_agent` |
| Disabling | `disabled_mcps`, `disabled_agents`, `disabled_skills`, `disabled_hooks`, `disabled_commands`, `disabled_tools` |
| Tasks | `tasks`, `task` (legacy), `morpheus` (legacy), `background_task`, `plans` |
| Quality | `tdd_enforcer`, `softwareDevEnforcement`, `process`, `comment_checker`, `effort`, `matrix_loop`, `babysitting`, `runtime_fallback` |
| Skills and knowledge | `skills`, `skill_packs`, `knowledge` |
| Context and memory | `context_mode`, `dcp`, `headroom`, `rtk`, `memory` |
| Security | `security` |
| Tools and MCPs | `assembly`, `tool_gating`, `code_graph` |
| UI, browser, tmux | `notification`, `browser_automation_engine`, `tmux`, `auto_update` |
| Other | `experimental`, `matrixx_self_config`, `$schema`, `_migrations`, `new_task_system_enabled` (deprecated no-op) |

## Model routing

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `global_model` | `string` | - | `<provider>/<model>` applied to every agent and category. Hard override: when set, it wins over per-entry models. |
| `model_presets` | `record<string, Preset>` | - | Named provider/model bundles per agent/category. Applied with fill-in semantics: a preset never overwrites an explicit `model` on an entry. |
| `active_preset` | `string` | - | Name of the preset to apply from `model_presets`. |
| `model_presets_file` | `string` | - | Pointer to an external presets file (sibling `matrixx.presets.jsonc` by default). Inline `model_presets` entries override file entries per preset name. |
| `default_run_agent` | `string` | - | Agent used by `matrixx run`. Overridden by the `OPENCODE_DEFAULT_AGENT` env var. |
| `modelRequirements` | `object` | - | Config-driven `agents` / `categories` maps. Each entry: `fallbackChain` (`providers[]` + `model` + optional `variant`), `requiresModel`, `requiresAnyModel`, `requiresProvider`, `variant`. |
| `complexityDowngrades` | `object` | - | Nested maps to `<provider>/<model>` downgrade targets per category and complexity level. |

A preset entry is `{ model, variant? }` under `default_model`, `agents` or `categories`. The `/preset` slash command switches `active_preset` for the session; presets can also live in an external file so teams can share them.

```jsonc
{
  // Hard override: every agent and category runs this model.
  "global_model": "opencode/qwen3.6-plus-free"
}
```

```jsonc
{
  "model_presets": {
    "cheap": {
      "default_model": "opencode/qwen3.6-plus-free",
      "agents": { "oracle": { "model": "opencode/kimi-k2.5-free" } },
      "categories": { "bullet-time": { "model": "opencode/ling-3.0-flash-free" } }
    }
  },
  "active_preset": "cheap"
}
```

Model resolution order, first match wins: `global_model` override, UI-selected model, per-entry config `model`, category default, fallback chain, system default. See [Agents](../reference/agents.md) for the per-agent chains.

## Agents and categories

| Key | Type | Description |
|-----|------|-------------|
| `agents_file` | `string` | Pointer to an external agents file (sibling `matrixx.agents.jsonc` by default). The file holds `agents` and `categories` blocks with the same shapes as the inline keys. |
| `agents` | `object` | **Deprecated.** Inline per-agent overrides. Deep-merged per name over the `agents_file` entries (inline wins). Prefer `agents_file`. |
| `categories` | `object` | **Deprecated.** Inline per-category overrides, merged the same way. Prefer `agents_file`. |
| `agent_definitions` | `string[]` | Paths to external agent definition files. |
| `morpheus_agent` | `object` | Orchestrator toggles: `disabled`, `default_builder_enabled`, `planner_enabled`, `replace_plan`. |

The 21 built-in agent names (`BuiltinAgentNameSchema`): 13 core agents (`morpheus`, `keymaker`, `oracle`, `merovingian`, `operator`, `trinity`, `construct`, `seraph`, `smith`, `niobe`, `cipher`, `sentinel`, `sati`) and 8 `mouse-*` workers. The 8 category names (`BuiltinCategoryNameSchema`): `construct`, `source`, `rabbit-hole`, `glitch`, `bullet-time`, `blue-pill`, `the-one`, `transmission`.

Per-agent override fields (`AgentOverrideConfigSchema`):

| Field | Type | Notes |
|-------|------|-------|
| `model` | `string` | Deprecated on agents; inherit from a `category` instead. |
| `category` | `string` | Category whose model and settings the agent inherits. |
| `variant` | `string` | Model variant. |
| `skills` | `string[]` | Skill names injected into the agent prompt. |
| `request` | `object` | Structured request shape. |
| `system` | `string` | Full system prompt. |
| `system_append` | `string` | Appended to the system prompt. Supports `file://` URIs (`file:///abs`, `file://./rel`, `file://~/home`). |
| `disabled` | `boolean` | Removes the agent from the registry. |
| `steps` | `number` | Positive step budget. |
| `permissions` | `array` | Permission rules. Notable host actions: `execute` (Code Mode execution), `webfetch` (Code Mode `fetch()`), and `opencode_api` (Code Mode `fetch("opencode:///api/...")`, denied by default and re-allowed for `morpheus`, `keymaker`, `niobe`). |
| `description` | `string` | Override description. |
| `mode` | `"subagent" \| "primary" \| "all"` | Where the agent is exposed. |
| `color` | `string` | Hex color `#RRGGBB`. |
| `fallbackChain` | `array` | Custom fallback chain; overrides the default one for this agent. |

Category entries (`CategoryConfigSchema`) accept the same fields plus `fallback_models` (string or list) and `complexity_downgrades` (per-level model map).

```jsonc
// matrixx.agents.jsonc (sibling of matrixx.jsonc)
{
  "agents": {
    "oracle": { "category": "source", "steps": 80 },
    "trinity": { "model": "opencode/deepseek-v4-flash-free" }
  },
  "categories": {
    "bullet-time": { "model": "opencode/ling-3.0-flash-free" }
  }
}
```

```jsonc
{
  // matrixx.jsonc
  "agents_file": "./matrixx.agents.jsonc"
}
```

## Disabling components

Six deny lists, each an array of names:

| Key | Accepts | Source of names |
|-----|---------|-----------------|
| `disabled_mcps` | MCP names | `context7` (see [Tools and MCPs](#tools-and-mcps)) |
| `disabled_agents` | Built-in agent names | 21 names, see [Agents and categories](#agents-and-categories) |
| `disabled_skills` | Built-in skill names | 71 names, `BuiltinSkillNameSchema` in `src/config/schema/agent-names.ts` |
| `disabled_hooks` | Hook names | 58 enum names + 12 retained no-op literals + 1 alias, `src/config/schema/hooks.ts` |
| `disabled_commands` | Built-in command names | 25 names, see [Commands](../reference/commands.md) |
| `disabled_tools` | Tool names | Any registered tool name. |

```jsonc
{
  "disabled_hooks": ["comment-checker", "agent-usage-reminder"],
  "disabled_commands": ["init-deep", "start-work"],
  "disabled_mcps": ["context7"]
}
```

Hook-name notes:

- Eleven retained-deprecated literals (`todo-continuation-enforcer`, `compaction-todo-preserver`, `tasks-todowrite-disabler`, `task-notepad`, `task-continuation-enforcer`, `preemptive-compaction`, `background-notification`, `background-task-blocker`, `delegate-task-retry`, `subagent-block`, `unstable-agent-babysitter`) still parse so old configs keep loading, but resolve to no-ops. Listing them has no effect.
- `anthropic-context-window-limit-recovery` is an alias for `context-window-limit-recovery`.
- `directory-agents-injector` auto-disables on OpenCode 1.1.37+, which injects subdirectory AGENTS.md files natively.
- `startup-toast` is a sub-feature of `auto-update-checker`: disable only the toast with `disabled_hooks: ["startup-toast"]`, or all update checking with `"auto-update-checker"`.

A `["todowrite", "todoread"]` entry in `disabled_tools` is a no-op since v2.7: both tools are unreachable, so there is nothing for the list to act on. The key is still honored for tool names OpenCode registers.

The full hook list lives in [Hooks](../reference/hooks.md).

## Tasks

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `tasks.enabled` | `boolean` | `true` | **Retained-deprecated, ignored.** The file-backed task system is unconditional; `false` logs a one-time deprecation warning. |
| `tasks.scope` | `"global" \| "project"` | `"project"` | `project` stores tasks in `.matrixx/tasks` per project; `global` in `<opencode-config>/tasks/{listId}`. |
| `tasks.storage_path` | `string` | - | Absolute or relative storage path override. Bypasses scope resolution when set. |
| `tasks.task_list_id` | `string` | - | Forces the task list ID (alternative to the `REDPILL_TASK_LIST_ID` env var). |
| `tasks.stale_after_hours` | `number` | `24` (min `0.25`) | Hours without file activity before a pending task counts as stale. Fractional hours allowed (floor 15 minutes). |
| `tasks.background_stale_after_hours` | `number` | `2` (min `0.25`) | Window used only by the background completion gates: a task with no file activity for this long stops blocking completion of its worker. |
| `tasks.session_scoped` | `boolean` | `true` | Continuation enforcement only considers tasks from the current session (and its subagents). |
| `tasks.pollTimeoutMs` | `number` | `600000` (min `60000`) | Poll budget in ms for blocking subagent waits. Raise it when an agent delegates to children with long wall times. |
| `task` | `object` | - | **Legacy.** Only `pollTimeoutMs`. Use `tasks.pollTimeoutMs`. |
| `morpheus.tasks` | `object` | - | **Legacy.** Same-named keys act as fallback when `tasks.*` is unset. |
| `background_task.handleTtlMs` | `number` | `1800000` (min `60000`) | How long persisted `.matrixx/bg-handles/*.json` survive for revival, and how long terminal tasks and completion notifications stay in memory. |
| `background_task.wallClockTimeoutMs` | `number` | `0` (off) | Elapsed-time bound for a background task in ms. `0` disables; otherwise min `60000`. |
| `background_task.dedupeActiveDelegations` | `boolean` | `false` | Reuse an active pending/running task with the same parent session and delegation key instead of launching a duplicate. |
| `plans.max_plan_file_bytes` | `number` | `143360` (min `10240`, max `524288`) | Size cap for a single plan file. |
| `plans.smith_max_review_rounds` | `number` | `8` (min `2`, max `20`) | Ceiling on Smith review rounds in Oracle high-accuracy mode. |

All other `background_task` keys (`circuitBreaker`, `wakeScheduler`, `jobBoard`, `defaultConcurrency`, `staleTimeoutMs` and friends) are deprecated no-ops: they parse and are ignored.

```jsonc
{
  "tasks": {
    "scope": "project",
    "stale_after_hours": 24,
    "background_stale_after_hours": 2,
    "session_scoped": true,
    "pollTimeoutMs": 900000
  }
}
```

Task files are managed with the `task_*` tools and plan files with the `plan_*` tools; raw bash edits to `.matrixx/tasks/` and `.matrixx/plans/` are blocked by the `task-edit-guard` hook.

## Quality

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `tdd_enforcer.enabled` | `boolean` | `true` | Fail-closed: TDD enforcement (tests alongside source, BDD comments, fail-implement-pass) is on by default. Set `false` to opt out. |
| `softwareDevEnforcement.enabled` | `boolean` | `true` | Master switch for the software-dev template enforcement. |
| `softwareDevEnforcement.orchestrators` | `string[]` | `["morpheus", "niobe"]` | Agents that receive the full template. |
| `softwareDevEnforcement.executorsSubset` | `string[]` | `["tdd-enforcer", "git-master"]` | Mouse subset for code-writing delegations. Must never contain `software-dev`. |
| `softwareDevEnforcement.mode` | `"failClosed" \| "autoAppend"` | `"failClosed"` | `failClosed` throws and auto-appends; `autoAppend` appends only. |
| `process.definition_of_done.commands` | `string[]` (min 1) | `["bun run test"]` | Definition-of-done command list. Empty arrays are rejected by the schema. |
| `process.definition_of_done.require_lsp_clean` | `boolean` | `true` | Require clean `lsp_diagnostics` (0 errors) before completion. |
| `process.strict_gates.seraph` | `boolean` | `true` | Seraph always runs before planning. |
| `process.strict_gates.smith` | `boolean` | `true` | Smith always runs after the plan. |
| `process.verification_ledger.enabled` | `boolean` | `false` | Opt-in verification ledger. |
| `process.verify_gate.required` | `boolean` | `false` | Opt-in verify gate. |
| `comment_checker.custom_prompt` | `string` | - | Replaces the default comment-scan warning body. `{{comments}}` is substituted with the detected-comments XML. Scanning runs in-process via ast-grep; no external binary. |
| `effort.enabled` | `boolean` | `true` | Per-session effort accounting (weighted compute/action/epistemic/coordination score plus token cost). |
| `effort.report` | `("toast" \| "log" \| "parent" \| "off")[]` | `["parent"]` | Where the report is delivered. |
| `effort.weights` | `object` | `0.5 / 0.25 / 0.15 / 0.1` | Relative weight per dimension (`compute`, `action`, `epistemic`, `coord`). |
| `effort.prices` | `object` | see `src/config/schema/effort.ts` | USD per 1k tokens (`inputPer1k`, `outputPer1k`, `cacheReadPer1k`, `cacheWritePer1k`). |
| `effort.toolCosts` | `object` | `{}` | Flat USD cost per tool invocation, keyed by tool name. |
| `effort.maxMessages` | `number` | `200` | Messages retained per effort trace. |
| `effort.maxBytes` | `number` | `2097152` | Maximum serialized trace size. |
| `effort.rollup` | `boolean` | `false` | Aggregate child-agent effort into the parent report. |
| `matrix_loop.enabled` | `boolean` | `false` | Opt-in self-referential development loop. |
| `matrix_loop.default_max_iterations` | `number` | `100` (min `1`, max `1000`) | Default iteration cap per loop. |
| `matrix_loop.state_dir` | `string` | `.opencode/` | Loop state directory, relative to the project root. |
| `babysitting.timeout_ms` | `number` | `120000` | Monitoring timeout for unstable agents (forced background mode on flaky providers). |
| `runtime_fallback.enabled` | `boolean` | `false` | Automatic model fallback on provider errors. |
| `runtime_fallback.retry_on_errors` | `number[]` | `[429, 500, 502, 503, 504]` | HTTP status codes that trigger fallback. |
| `runtime_fallback.max_fallback_attempts` | `number` | `3` | Fallback attempts per session. |
| `runtime_fallback.cooldown_seconds` | `number` | `60` | Cooldown before a failed model is retried. |
| `runtime_fallback.timeout_seconds` | `number` | `30` (`0` off) | Response wait before timeout-based fallback. |
| `runtime_fallback.notify_on_fallback` | `boolean` | `true` | Toast when switching models. |

```jsonc
{
  "tdd_enforcer": {
    "enabled": false
  }
}
```

Quality workflows (lint gates, review rounds, audit commands) are documented in [Quality](../guides/quality.md).

## Skills and knowledge

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `skills` | `string[]` or `object` | - | Either a list of skill names, or an object with `sources` (string or `{ path, recursive?, glob? }`), `enable`, `disable`, plus per-skill entries (`true`/`false` or a definition object with `description`, `template`, `from`, `model`, `agent`, `subtask`, `argument-hint`, `allowed-tools`, `disable`, ...). |
| `skill_packs.enabled` | `boolean` | `true` | External Python-backed skill packs under a separate root. |
| `skill_packs.root` | `string` | - | Pack root directory (relative to the project or absolute). |
| `skill_packs.auto_install` | `boolean` | `false` | Install missing packs on first use. Opt-in. |
| `skill_packs.pinned_versions` | `object` | - | Exact version pins keyed by pack name. |
| `skill_packs.allow_network_packs` | `boolean` | - | Unset means network packs are not allowed. |
| `skill_packs.allow_api_key_packs` | `boolean` | - | Unset means packs that need an API key are not allowed. |
| `skill_packs.python_bin` | `string` | - | Python interpreter for pack scripts; unset resolves `python3` then `python` (plus `py -3` on Windows). |
| `skill_packs.disabled_packs` | `string[]` | - | Pack names to skip. |
| `skill_packs.disabled_skills` | `string[]` | - | Skill identifiers (`pack/skill`) to skip. |
| `skill_packs.timeout_ms` | `number` | `12000` | Per-pack subprocess timeout. |
| `skill_packs.max_stdout_bytes` | `number` | `12288` | Captured subprocess stdout cap. |
| `knowledge.hubs` | `array` | `[]` | External knowledge hubs. Each hub: `name`, `path` (required), `index` (`_index.md`), `scope` (`global` or `project`), `mode` (`router-only` or `pinned`), `exclude` (`[]`), `pinnedFiles` (`[]`). |

Hubs exclude `*.docx`, `*.pptx`, `*.zip` and `node_modules/**` by default (merged under each hub's own `exclude`). A hub whose `path` references an unset environment variable is skipped with one warning.

```jsonc
{
  "skills": {
    "sources": ["./.opencode/skills", { "path": "~/shared-skills", "recursive": true }],
    "disable": ["zeromq-core"]
  }
}
```

See [Skills](../reference/skills.md) for the built-in catalog and [Skill packs](../guides/skill-packs.md) for pack authoring. Knowledge hub routing is documented in [Knowledge hubs](../guides/knowledge-hub.md).

## Context and memory

Five layers keep context small. Each layer is independent; the first four have external install steps covered in [External dependencies](../getting-started/external-dependencies.md), and the full architecture lives in [Context management](../guides/context-management.md).

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `context_mode.enabled` | `boolean` | `true` | Inject `ctx_*` tool-sandbox discipline into prompts when context-mode tools are present. |
| `context_mode.enforce` | `boolean` | `false` | When `true`, the `context-mode-enforcer` hook blocks the tools in `blocked_tools` for analysis (reads warn only). `webfetch` has no standalone tool since OpenCode v2.7: when `enforce` is on, a context-mode substitute is present, and the `ctx_*` tools are available, Matrixx instead synthesizes a per-agent `webfetch` permission deny on the host; without them the enforcer hook check remains the fallback. |
| `context_mode.blocked_tools` | `string[]` | `["grep", "glob", "webfetch"]` | Tools gated when `enforce` is on. Accepts `read`, `grep`, `glob`, `bash` (deprecated alias), `shell`, `webfetch`. The default list is unchanged. |
| `dcp.enabled` | `boolean` | `true` | Bridge to the external DCP plugin. |
| `dcp.default_profile` | `string` | `"balanced"` | Profile applied at startup: `economy`, `balanced`, `performance`, `ultimate` (plus a `brutal` builtin). Matrixx writes `~/.config/opencode/dcp.jsonc` from it. |
| `dcp.profiles` | `object` | builtins | Per-profile overrides keyed by profile name (`compress`, `strategies`, `commands`, `manualMode`, `pruneNotification`, ...). |
| `dcp.watchdog` | `object` | on, `25%` / `10%` / 2 turns | Injects a compress directive above `abovePercent`, targeting `targetPercent`, waiting `cooldownTurns` between directives. `keywordTrigger` (default on) fires the same directive on keywords `dcp-compress`, `compress context`, `run dcp`. |
| `dcp.handoffCompression` | `object` | on, `6 / 2 / 3` | Truncates background-task result messages at the handoff boundary: `maxMessages`, `keepFirst`, `keepLast`. |
| `headroom.enabled` | `boolean` | `false` | Detect and discipline the external Headroom proxy (`headroom_retrieve` / `headroom_stats`). Opt-in. |
| `headroom.proxyUrl` | `string` (URL) | - | Proxy URL, e.g. `http://127.0.0.1:8787`. |
| `headroom.project`, `headroom.backend` | `string` | - | CCR scoping and backend identifier. |
| `rtk.enabled` | `boolean` | `false` | Rewrite bash output through the external `rtk` binary. Opt-in. |
| `rtk.binary_path` | `string` | `"rtk"` on `PATH` | Path to the `rtk` binary. |
| `rtk.timeout_ms` | `number` | `5000` (min `1000`, max `30000`) | Rewrite subprocess timeout. |
| `memory.backend` | `"off" \| "native" \| "lcm" \| "supermemory"` | `"off"` | Session-memory backend selector. One at a time; `lcm` and `supermemory` force the native hook off. |
| `memory.native.enabled` | `boolean` | `false` | Opt-in native backend: JSONL store under `.matrixx/memory/` with deterministic recall quotas. |
| `memory.enabled` | `boolean` | - | **Deprecated flat alias.** `true` resolves to the native backend with a one-time warning. |

```jsonc
{
  "dcp": {
    "default_profile": "economy"
  }
}
```

```jsonc
{
  "rtk": {
    "enabled": true
  }
}
```

```jsonc
{
  "memory": {
    "backend": "native",
    "native": {
      "enabled": true
    }
  }
}
```

Native memory tuning keys (`memory.native.*`: `ignoreToolPrefixes`, `scopeDefaults`, `scopeProfiles`, `retention`, `perMessageBudget`, `automaticRetrieval`, `compactContextLimit`, `systemHint`) are experimental; defaults are listed in `src/config/schema/memory.ts`.

## Security

All `security.*` sub-blocks are additive with secure defaults. Hooks involved: `secret-leak-guard`, `env-file-write-guard`, `input-secret-guard`.

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `security.secret_scanning.enabled` | `boolean` | `true` | Intercept `git commit` / `git push` and scan with gitleaks. |
| `security.secret_scanning.tool` | `"gitleaks"` | `"gitleaks"` | Scanner binary. |
| `security.secret_scanning.block_on_detection` | `boolean` | `true` | Block the git operation when a secret is found. |
| `security.secret_scanning.allowlist_paths` | `string[]` | - | Glob patterns excluded from scanning. |
| `security.env_file_guard.enabled` | `boolean` | `true` | Block agent writes to sensitive files (`.env`, `*.pem`, `*.key`, `id_rsa`, `credentials.json`, ...). |
| `security.env_file_guard.blocked_patterns` | `string[]` | 14 patterns | Glob patterns blocked from write/edit. |
| `security.env_file_guard.allowed_paths` | `string[]` | - | Explicit exceptions despite matching patterns. |
| `security.dependency_audit.enabled` | `boolean` | `false` | Dependency vulnerability auditing. |
| `security.dependency_audit.on_package_change` | `boolean` | `true` | Re-audit when `package.json` / `bun.lockb` changes. |
| `security.input_secret_guard.enabled` | `boolean` | `true` | Detect secrets in user messages before they reach the provider (local-only, no network). |
| `security.input_secret_guard.mode` | `"prompt" \| "block" \| "off"` | `"prompt"` | Governs advisory heuristic (warn-severity) output: `"prompt"` and `"block"` show the advisory toast + injected note, `"off"` suppresses it. Does not decide blocklist handling — `blocklist_mode` alone decides prompt vs hard-block for deterministic blocklist findings. |
| `security.input_secret_guard.blocklist_mode` | `"prompt" \| "block"` | `"prompt"` | Alone decides the action for deterministic blocklist (block-severity, gitleaks rules) findings: allow-once prompt flow or hard block. |
| `security.input_secret_guard.warnlist_mode` | `"prompt" \| "off"` | `"prompt"` | Advisory output for heuristic warn-severity findings (keyword proximity plus entropy): toast + injected note only; never blocks. `off` suppresses it (as does `mode: "off"`). |
| `security.input_secret_guard.allowlist_patterns` | `string[]` | - | RE2 patterns that suppress detection for matching spans. |
| `security.input_secret_guard.detection.entropy_threshold` | `number` | `4.5` (0-8) | Shannon entropy gate for high-entropy tokens. |
| `security.input_secret_guard.detection.max_scan_bytes` | `number` | `65536` | Scan slice cap (min `1024`, max `262144`). |
| `security.command_expansion.project_scope_execution` | `boolean` | `false` | Allow `!cmd` shell expansion in project-scope commands. |
| `security.command_expansion.project_scope_file_refs` | `boolean` | `false` | Allow `@file` inclusion in project-scope commands. |
| `security.command_expansion.allowlist` | `string[]` | `[]` | Command names exempt from the project-scope block. |
| `security.file_reference.max_bytes` | `number` | `262144` | Max bytes per referenced file (256 KiB). |
| `security.file_reference.max_total_bytes` | `number` | `1048576` | Max bytes across all references in one message (1 MiB). |
| `security.logging.max_bytes` | `number` | `1048576` | Log rotation threshold. |
| `security.logging.max_files` | `number` | `3` | Rotated log files kept. |
| `security.logging.redact` | `boolean` | `true` | Redact secret-shaped strings in log output. |
| `security.document_reader.enabled` | `boolean` | `false` | **Deprecated, no effect.** The `document_reader` MCP is retired. The key still parses for backward compatibility and is safe to leave or remove. Setting `true` produces a startup notice asking you to remove the block. |
| `security.auto_update.auto_install` | `boolean` | `false` | Install available updates automatically (default is notify-only). |
| `security.auto_update.require_integrity` | `boolean` | `true` | Require registry integrity metadata before installing; fails closed without it. |

**Skill content scanning.** `load_skills` content is wrapped in `<matrixx-skill-content>...</matrixx-skill-content>` tags by `wrapSkillContent` (`src/shared/subagent/skill-block.ts`; exported as `SKILL_CONTENT_OPEN_TAG` / `SKILL_CONTENT_CLOSE_TAG`). On `chat.message`, `input-secret-guard` classifies only leading `<matrixx-skill-content>` blocks and leading software-dev enforcement blocks (wrapped in `<system-reminder>`) as skill text and scans them blocklist-only (deterministic secret rules; warnlist heuristics and entropy checks are skipped). The remaining user text receives the full scan. Unclosed or non-leading markers receive no exemption and get the full scan as user text.

```jsonc
{
  "security": {
    "secret_scanning": { "enabled": true, "block_on_detection": true },
    "input_secret_guard": { "mode": "prompt" },
    "command_expansion": {
      "project_scope_execution": true,
      "project_scope_file_refs": true,
      "allowlist": ["my-trusted-command"]
    }
  }
}
```

## Tools and MCPs

One MCP server ships built-in: `context7` (library docs). Web search, GitHub code search, and document conversion are native tools, not MCPs; document conversion is the native `document_to_markdown` tool, gated by `tool_gating.documents`. See [MCPs](../reference/mcps.md) and [Tools](../reference/tools.md).

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `assembly.enabled` | `boolean` | `true` | Enable the assembly tool. Registration also requires `providers` (>= 2) and `synthesizer`. |
| `assembly.providers` | `array` | - | `{ providerID, modelID }` voter pairs; at least `default_voters` distinct providers when `require_distinct_providers` is on. |
| `assembly.synthesizer` | `object` | - | `{ providerID, modelID }` model that narrates the vote; required. |
| `assembly.default_voters` | `number` | `3` | Default voters (2-5). |
| `assembly.default_rounds` | `number` | `1` | Minimum rounds always executed (1-3). |
| `assembly.max_rounds` | `number` | `2` | Hard cap for disagreement-driven escalation (1-3). |
| `assembly.escalate_below` | `number` | `0.6` | Run another round when vote agreement falls below this ratio (0-1). A 2/3 majority does not escalate. |
| `assembly.timeout_ms` | `number` | `120000` | Max wait per voter (10000-300000). |
| `assembly.total_timeout_ms` | `number` | `300000` | Max total wall-clock time for one run. |
| `assembly.max_concurrency` | `number` | `5` | Max voter sessions spawned concurrently (1-5). |
| `assembly.require_distinct_providers` | `boolean` | `true` | Require voters from distinct providers. |
| `assembly.read_only_voters` | `boolean` | `true` | Deny write/edit/patch/shell/subagent/assembly to voter and narrator sessions. |
| `assembly.cache.enabled` | `boolean` | `false` | Cache successful quorum results by question, models, mode, rounds, escalation policy, read-only, per-voter timeout, and total budget. |
| `assembly.cache.ttl_ms` | `number` | `300000` | Cache TTL in ms. |
| `tool_gating.bdd_tools` | `boolean` | auto | Register BDD tools when `*.feature` files are found under the project. `true`/`false` force the outcome. |
| `tool_gating.pdf_figures` | `boolean` | auto | Register `pdf_extract_figures` when `*.pdf` files are found. |
| `tool_gating.documents` | `boolean` | auto | Register the native `document_to_markdown` tool when a supported document extension (.pdf, .docx, .docm, .xlsx, .xlsm, .pptx, .htm, .html, .csv, .json, .xml, .epub, .txt, .md, .rst, .yaml, .yml) exists under the project directory. `true`/`false` force the outcome. |
| `tool_gating.documents_backend` | `enum` (`auto` \| `markitdown` \| `builtin`) | auto | Converter preference for `document_to_markdown`: `auto` prefers MarkItDown (via `uvx`) then the TypeScript backend; `markitdown` requires `uvx`; `builtin` forces the in-process backend. |
| `tool_gating.look_at` | `boolean` | auto | Register the multimodal `look_at` tool when the construct agent is enabled and a media file is found. |
| `tool_gating.preset_tools` | `boolean` | `false` | Register the `preset` tool; the `/preset` command remains the supported path. |
| `tool_gating.session_cleanup` | `boolean` | - | Destructive and rarely needed: opt in with `true`, then call with `apply=true`. |
| `tool_gating.uiux_tools` | `boolean` | auto | Register `uiux_*` pack tools when the core pack is installed. |
| `code_graph.enabled` | `boolean` | `false` | Register the `code_graph` tool (persistent code knowledge graph: tree-sitter index, BM25 keyword search, status). Pure opt-in; nothing indexes until an `index` call. |
| `code_graph.languages` | `array` | all shipped | Restrict indexing to a subset of `typescript`, `tsx`, `javascript`, `jsx`, `python`, `go`, `rust`, `java`. |
| `code_graph.max_files` | `number` | `2000` | Upper bound on files parsed per index run; larger workspaces report the graph as truncated. |
| `code_graph.output` | `string` | `.matrixx/code-graph/knowledge-graph.json` | Output path for the persisted graph, relative to the project root. |

```jsonc
{
  "assembly": {
    "enabled": true,
    "providers": [
      { "providerID": "opencode", "modelID": "kimi-k2.5-free" },
      { "providerID": "zai-coding-plan", "modelID": "glm-4.7" }
    ],
    "synthesizer": { "providerID": "opencode", "modelID": "kimi-k2.5-free" },
    "default_voters": 2,
    "default_rounds": 1,
    "max_rounds": 2,
    "escalate_below": 0.6
  }
}
```

The `code_graph` feature has its own guide with tool actions, output behavior, and the shipped-language list: see [Code graph](../guides/code-graph.md).

## UI, browser and tmux

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `notification.force_enable` | `boolean` | `false` | Force session notifications even when external notification plugins are detected. |
| `notification.injection_notices.persistent` | `boolean` | `false` | Mirror injection notices as persistent model-visible messages instead of toast-only. Costs context. |
| `browser_automation_engine.provider` | `"playwright" \| "agent-browser" \| "dev-browser" \| "playwright-cli"` | `"playwright"` | Backend for the browser skills. `agent-browser` needs the agent-browser CLI installed globally. |
| `tmux.enabled` | `boolean` | `false` | Parallel-agent pane visibility in tmux. |
| `tmux.layout` | enum | `"main-vertical"` | `main-horizontal`, `main-vertical`, `tiled`, `even-horizontal`, `even-vertical`. |
| `tmux.main_pane_size` | `number` | `60` (20-80) | Main pane size percentage. |
| `tmux.main_pane_min_width` | `number` | `120` (min `40`) | Minimum main pane width. |
| `tmux.agent_pane_min_width` | `number` | `40` (min `20`) | Minimum agent pane width. |
| `auto_update` | `boolean` | `true` | Passes update-check behavior to the session hooks. |

```jsonc
{
  "browser_automation_engine": {
    "provider": "agent-browser"
  },
  "tmux": {
    "enabled": true,
    "layout": "main-vertical"
  }
}
```

## Other

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `experimental.auto_resume` | `boolean` | `false` | Auto-resume after successful recovery from thinking-block errors. |
| `experimental.truncate_all_tool_outputs` | `boolean` | `false` | Truncate all tool outputs, not just whitelisted tools. The truncator hook is on by default; disable it via `disabled_hooks: ["tool-output-truncator"]`. |
| `experimental.plugin_load_timeout_ms` | `number` | `10000` (min `1000`) | Timeout for plugin component loading during config init. |
| `experimental.context_warning_threshold` | `number` | `0.70` (0.1-0.95) | Warn threshold for the read-only context-window monitor. |
| `experimental.safe_hook_creation` | `boolean` | `true` | Wrap hook creation in try/catch so one failing hook cannot crash the plugin. |
| `experimental.hashline_edit` | `boolean` | - | Enable the hashline-anchored edit tool. |
| `experimental.aggressive_truncation`, `experimental.preemptive_compaction`, `experimental.preemptive_compaction_threshold` | - | - | **Deprecated no-ops.** The hooks they tuned were removed; they still parse and are ignored. |
| `experimental.task_system` | `boolean` | - | **Deprecated.** Parsed and ignored; warns once when set to `false`. The legacy system it toggled is gone. |
| `matrixx_self_config.enabled` | `boolean` | `false` | Opt-in skill that lets agents edit Matrixx's own config. |
| `matrixx_self_config.proactive` | `boolean` | `false` | Proactive mode for the same skill. |
| `_migrations` | `string[]` | - | Internal migration history. Do not edit. |
| `new_task_system_enabled` | `boolean` | - | **Deprecated no-op** since v2.7. Parsed, ignored, warns once. Remove it. |

Two features need no matrixx config and live elsewhere:

- **LSP servers** are configured in `opencode.json(c)` under the native `lsp` key. Matrixx has no top-level `lsp` key.
- **Nested delegation depth** is capped by `experimental.subagent_depth` in `opencode.json(c)`, read per spawn; a plugin cannot set it. Restart OpenCode after changing it.

Environment variables:

| Variable | Description |
|----------|-------------|
| `OPENCODE_CONFIG_DIR` | Overrides the user config directory. |
| `OPENCODE_DEFAULT_AGENT` | Overrides `default_run_agent`. |
| `REDPILL_TASK_LIST_ID` | Alternative to `tasks.task_list_id`. |

## Migration notes

Legacy keys still parse so old configs keep loading. Remove them at your own pace:

| Legacy | Replacement | Behavior |
|--------|-------------|----------|
| `agents`, `categories` (inline) | `agents_file` (`matrixx.agents.jsonc`) | Deep-merged per name; inline entries win over file entries. |
| `new_task_system_enabled` | remove | No-op since v2.7, warns once. |
| `experimental.task_system` | remove | No-op since v2.7; parsed and ignored. |
| `tasks.enabled: false` | remove | Ignored: the task system is unconditional. Warns loudly. |
| `task.pollTimeoutMs` | `tasks.pollTimeoutMs` | Legacy fallback; explicit `tasks.*` wins. |
| `morpheus.tasks.*` | `tasks.*` | Legacy fallback; explicit `tasks.*` wins. |
| `memory.enabled: true` | `memory.backend: "native"` + `memory.native.enabled: true` | Deprecated flat alias, warns once. |
| `websearch` (top-level) | remove | Key is stripped at load with a one-time warning; the native `websearch` tool needs no config. |
| `background_task` concurrency and related timing keys | remove | Deprecated no-ops; parse and are ignored. |
| Retired agent / hook / skill / command names | current names (or removed) | Auto-migrated by `src/shared/migration/` at load; 14 retired hook names map to no-ops with one warning, and retired skill/command names (`security-review`, `quality-assurance`) are stripped with a log (`RETIRED_SKILL_NAMES` / `RETIRED_COMMAND_NAMES`). |

## Related

- [`matrixx.example.jsonc`](../../matrixx.example.jsonc): exhaustive commented example for every key.
- [External dependencies](../getting-started/external-dependencies.md): installing and disabling DCP, RTK, context-mode, Headroom, memory backends, `uvx`, tmux and browser CLIs.
- [Context management](../guides/context-management.md): the five-layer context architecture behind `context_mode`, `dcp`, `rtk`, `headroom` and `memory`.
- [Installation](../getting-started/installation.md): installer, prerequisites and `doctor`.
- [Agents](../reference/agents.md), [Hooks](../reference/hooks.md), [Commands](../reference/commands.md), [Skills](../reference/skills.md), [MCPs](../reference/mcps.md), [Tools](../reference/tools.md).
- [CLI guide](../guides/cli.md): `doctor`, `setup` and other CLI entries.
