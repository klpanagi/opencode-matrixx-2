# Context Management

> **Audience:** User

Matrixx orchestrates five complementary layers for context management: L0 Native, L1 RTK, L2 context-mode, L3 DCP, and L4 Headroom. Each layer owns a distinct slice of the context lifecycle and addresses a different loss mode. Enable any subset; the layers do not overlap or double-compress.

| Layer | Owner | Mechanism | Typical reduction | Config key |
|---|---|---|---|---|
| L0 Native | Matrixx | Warnings, Anthropic recovery, compaction injection, output truncators | Prevents OOM, keeps headroom | `experimental.*`, `disabled_hooks` |
| L1 RTK | `rtk-ai/rtk` | Bash output rewrite: filtering, grouping, deduplication | 60 to 90% on bash | `rtk` |
| L2 context-mode | `mksglu/context-mode` | FTS5 sandbox, `ctx_*` tools, Think-in-Code | Up to 98% of tool output | `context_mode` |
| L3 DCP | `@tarquinen/opencode-dcp` | Profile-tiered history pruning | Tiered, see profiles below | `dcp` |
| L4 Headroom | `headroomlabs-ai/headroom` | Proxy compression with retrieval on demand | 60 to 95% JSON, 15 to 20% coding | `headroom` |

### How the layers fit together

Each layer fixes one loss mode, so they compose cleanly instead of fighting each other:

| Loss mode | Layer | What it does about it |
|---|---|---|
| The session dies when context overflows | L0 | Warns at a threshold, recovers from limit errors, keeps critical state across compaction |
| Verbose bash floods the context | L1 | Rewrites the command so the model gets a summary, not raw output |
| A large tool output is pasted wholesale | L2 | Indexes it in a sandbox and returns only the derived answer |
| Old history lingers long after it mattered | L3 | Prunes and compresses history by tier |
| Repeated content crosses the wire every turn | L4 | Compresses traffic at a proxy with retrieval on demand |

A minimal setup is L0 plus L2. Add L1 for bash-heavy sessions, L3 for long runs, L4 when you want proxy compression across projects. Install, verify, and disable details for every external layer live in [External dependencies](../getting-started/external-dependencies.md); this page covers what each layer does and how to tune it.

---

## L0 Native: hooks that ship with Matrixx

No external install is required. Each hook can be disabled by name via `disabled_hooks` in `matrixx.jsonc`. See [Hooks reference](../reference/hooks.md) for the full table.

### context-window-monitor

| Property | Value |
|---|---|
| Event | `tool.execute.after` |
| Threshold | `experimental.context_warning_threshold`, a number from 0.1 to 0.95, default 0.70 of the Anthropic limit (1M when `ANTHROPIC_1M_CONTEXT=true`) |
| Behavior | Injects a Context Status message (used% / remaining%) once per session, Anthropic only |
| Source | `src/hooks/context-window-monitor.ts` |

### context-window-limit-recovery

| Property | Value |
|---|---|
| Event | Session `event` (parses `context limit` / `token limit` errors on idle) plus `tool.execute.after` |
| Behavior | When a limit error is detected on any provider, runs three fallback strategies in order: aggressive truncation, summarize and retry with exponential backoff, then target-token truncation. Caps retried API calls and escalates via toast |
| Config key | `experimental.aggressive_truncation` influences the first strategy |
| Source | `src/hooks/context-window-limit-recovery/` |

### compaction-context-injector

| Property | Value |
|---|---|
| Event | Compaction (`onSummarize`) |
| Behavior | Injects MUST-include sections into every compaction summary so critical state survives: Goal, Work Completed, Remaining Work, Constraints, Key Decisions, Active Skills, Continuity notes |
| Source | `src/hooks/compaction-context-injector/` |

### tool-output-truncator

| Property | Value |
|---|---|
| Event | `tool.execute.after` |
| Behavior | Truncates tool output that exceeds the cap: 50k tokens (~200k chars) by default and 10k tokens for `read`/LSP dumps. With `experimental.truncate_all_tool_outputs: true` it truncates every tool output instead of only the whitelist |
| Disable | `"tool-output-truncator"` in `disabled_hooks`. The name `grep-output-truncator` is not valid; it fails Zod validation |
| Source | `src/hooks/tool-output-truncator.ts` |

Two retired names still parse but do nothing. `preemptive-compaction` and its `experimental.preemptive_compaction` / `preemptive_compaction_threshold` keys are retained-deprecated no-ops; do not add them to `disabled_hooks` for effect. The `quality-gate` hook is likewise a pure non-blocking wrapper that runs no checks; verification lives in the `quality-gate` skill, and formatting belongs to OpenCode's native formatter pipeline.

---

## L1 RTK: bash output compression

[RTK](https://github.com/rtk-ai/rtk) is a Rust CLI that rewrites bash commands before they run. It recognizes 70+ patterns across git, npm, cargo, test runners, linters, and build tools, then applies filtering, grouping, and deduplication so the model sees a compact summary instead of raw verbose output.

```bash
# Without RTK: ~2000 tokens of git status noise
# With RTK:    ~200 tokens
$ rtk git status
2 files changed: src/config.ts, src/hooks/index.ts
```

The `rtk-bash-rewriter` hook runs on `tool.execute.before` for bash: it spawns `rtk rewrite <command>`, and exit code 0 or 3 means the rewrite succeeded. Any other outcome falls through and the original command runs untouched. Overhead is 10 to 20ms per command; RTK is silent when the binary is missing.

RTK is disabled by default. Enable it:

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",
  "rtk": {
    "enabled": true,
    "binary_path": "/usr/local/bin/rtk",
    "timeout_ms": 5000
  }
}
```

| Option | Type | Default | Notes |
|---|---|---|---|
| `enabled` | boolean | `false` | Opt in |
| `binary_path` | string | omitted | When omitted, resolves `rtk` from PATH |
| `timeout_ms` | number | `5000` | Integer, 1000 to 30000 |

L1 owns bash only. It does not touch the tool outputs L2 sandboxes, the history L3 prunes, or the network traffic L4 compresses.

---

## L2 context-mode: tool output sandboxing

[context-mode](https://github.com/mksglu/context-mode) is an external OpenCode plugin that keeps raw tool output out of the model context. Large outputs are indexed in an FTS5 sandbox and only the derived answer enters the conversation. The pattern is called Think-in-Code: instead of pasting 5000 lines into context, you run a small snippet over the content and keep the ~20 lines that answer the question.

It exposes ten tools: `ctx_batch`, `ctx_execute` (pass `file` for large files), `ctx_index`, `ctx_search`, `ctx_stats`, `ctx_doctor`, `ctx_upgrade`, `ctx_resume`, `ctx_purge`, and `compress`. Install and registration options are covered in [External dependencies](../getting-started/external-dependencies.md).

### Think-in-Code in one snippet

```bash
# Without context-mode: reading logs/ci-run.log puts all 5000 lines in context.

# With context-mode: analyze the file in the sandbox, return only the slice:
ctx_execute(
  file: "logs/ci-run.log",
  code: "const lines = CTX_FILE.split('\n');
         console.log(lines.filter(l => l.includes('ERROR')).join('\n'))"
)
# ~20 lines enter context; the full log stays in the FTS5 index for ctx_search.
```

Use `ctx_batch` when you have several shell commands and several questions about their combined output; use `ctx_execute` for a single derivation.

### The Matrixx gate

Matrixx provides the discipline prompt and the enforcer hook, configured in `matrixx.jsonc`:

```jsonc
{
  "context_mode": {
    "enabled": true,                    // default: true
    "enforce": false,                   // true = block gated tools, false = warn
    "blocked_tools": ["grep", "glob", "webfetch"]   // default set
  }
}
```

| Option | Default | Notes |
|---|---|---|
| `enabled` | `true` | `false` hides the discipline prompt and disables the enforcer |
| `enforce` | `false` | `true` blocks gated tools through the enforcer hook (and, for `webfetch`, a synthesized host permission deny); `false` warns only |
| `blocked_tools` | `["grep", "glob", "webfetch"]` | Allowed values: `read`, `grep`, `glob`, `bash`, `shell`, `webfetch`. `bash` and `shell` are aliases; naming either gates both. The default list is unchanged |

The `context-mode-enforcer` hook and the prompt builders both read the same resolved flags, so guidance and blocking never disagree. Semantics per tool:

- `read` is warn-only. A raw read is correct when you intend to edit the file, because Edit needs the exact bytes.
- `grep` / `glob` are blocked under `enforce: true` (warned otherwise). Use `ctx_search` for indexed recall, or `ctx_batch` / `ctx_execute` running `rg` for codebase search.
- `webfetch` is blocked under `enforce: true` when the `ctx_*` tools are available: Matrixx synthesizes a per-agent `webfetch` permission deny on the host, so a Code Mode `fetch()` fails. OpenCode v2.7 removed the standalone `webfetch` tool, so there is nothing left for the enforcer hook to block by name. Use `ctx_index` then `ctx_search` so the page bytes never enter the conversation.
- Shell commands that are analysis work (piping through `grep`/`awk`/`head`) are redirected to `ctx_batch` / `ctx_execute`. Shell stays correct for observing short fixed output (`git status`, `whoami`, `pwd`) and for state changes (`git`, `mkdir`, `rm`, `mv`).

Register the context-mode server per project, or pin an explicit `cwd`, so its working directory matches the project. `matrixx doctor` warns (`context-mode-cwd` check) when the registration lacks one. Running both the plugin form and the MCP form at once is not supported.

---

## L3 DCP: dynamic context pruning

[DCP](https://www.npmjs.com/package/@tarquinen/opencode-dcp) is an external OpenCode plugin that prunes conversation history by tier. Matrixx provides a thin bridge: the `dcp` config schema plus startup application of `dcp.default_profile`, written to `~/.config/opencode/dcp.jsonc` on the next session start.

### Built-in profiles

Defined in `BUILTIN_DCP_PROFILES` in `src/config/schema/dcp.ts`:

| Tier | Intent | `maxContextLimit` | `minContextLimit` | `nudgeFrequency` | Turn protection |
|---|---|---|---|---|---|
| `brutal` | Minimal context | 20% | 10% | 2 | off |
| `economy` | Aggressive | 30% | 20% | 2 | off |
| `balanced` | Default for most sessions | 60% | 30% | 3 | 2 turns |
| `performance` | Keep more history | 80% | 35% | 4 | 3 turns |
| `ultimate` | Maximum retention | 85% (protectTags) | 40% | 5 | 5 turns |

Switch tiers with a single key:

```jsonc
{
  "dcp": {
    "enabled": true,                 // default: true
    "default_profile": "balanced"    // brutal | economy | balanced | performance | ultimate
  }
}
```

There is no `dcp.base` section anymore. To override anything (compress settings, strategies, notification type, protected file patterns), key a profile by name under `dcp.profiles.<name>`; built-in values apply wherever you leave a field unset.

### The compress watchdog

`maxContextLimit` is advisory on its own: above it, DCP only nudges, and a session can stay over the ceiling when per-turn growth matches per-call savings. The Matrixx watchdog makes the ceiling enforceable. When the newest assistant message reports usage at or above `abovePercent` of the model window, Matrixx prepends an explicit compress directive to the tail of the last user message. Injection is tail-only (prompt-cache prefix untouched), idempotent, cooled down by `cooldownTurns`, and never applied to subagent sessions. It also triggers on the keywords `dcp-compress`, `compress context`, or `run dcp`.

| Key | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Turn the directive on or off |
| `abovePercent` | `25` | Arm at or above this percentage of the model window |
| `targetPercent` | `10` | Percentage the directive asks the model to reach |
| `cooldownTurns` | `2` | Turns to wait between directives while still over the ceiling |

Disable the watchdog hook with `"disabled_hooks": ["compress-watchdog"]`. Resolution needs the model window from the provider list; an unknown model fails open (no directive).

---

## L4 Headroom: network-proxy compression

[Headroom](https://github.com/headroomlabs-ai/headroom) is a proxy plus MCP provider that compresses history before it reaches the LLM. The proxy runs a `CacheAligner → ContentRouter → CCR` pipeline, and agents retrieve details on demand through `headroom_retrieve` and `headroom_stats`. It suits JSON-heavy sessions, long histories, and multi-project reuse where the same compressed context can be shared.

The flow: start the proxy with `headroom wrap` in front of your OpenCode command (for example `HEADROOM_WRAP=1 headroom wrap -- opencode`), confirm the MCP tools appear, and Matrixx detects `headroom_*` tools to inject retrieval discipline into agent prompts. Matrixx does not vendor Headroom; it provides the config bridge plus detection only. Native transport integration is deferred until upstream compaction stabilizes.

Headroom is disabled by default:

```jsonc
{
  "headroom": {
    "enabled": true,                          // default: false
    "proxyUrl": "http://127.0.0.1:8787",      // optional, default http://127.0.0.1:8787
    "project": "my-project",                  // optional, CCR scoping
    "backend": "openai"                       // optional, maps to HEADROOM_BACKEND
  }
}
```

| Option | Type | Default | Notes |
|---|---|---|---|
| `enabled` | boolean | `false` | Opt in |
| `proxyUrl` | string (url) | omitted | Proxy URL |
| `project` | string | omitted | CCR scoping |
| `backend` | string | omitted | `HEADROOM_BACKEND` |

---

## Session memory (experimental)

Opt-in recall across sessions via `memory.backend`, default `off`:

```jsonc
{
  "memory": {
    "backend": "native"    // off | native | lcm | supermemory, default off
  }
}
```

| Backend | Behavior |
|---|---|
| `off` | No session memory (default) |
| `native` | Stages tool outputs to a bounded buffer and flushes to JSONL under `.matrixx/memory/` on session idle or compaction; recall is a verbatim substring scan |
| `lcm`, `supermemory` | Delegate to external plugins; both force the native backend off |

Automatic retrieval has deterministic quotas: `maxChars 900`, `minTokens 2`, and hit caps of 2 messages / 1 summary / 1 artifact, with per-scope budgets (session 16, root 12, worktree 8, all 6). A flat `memory.enabled: true` still parses as a deprecated alias for the native backend. Entries that look like synthetic messages (task notifications, system reminders) are filtered on write and recall. This feature may change; treat it as experimental.

---

## Configuration reference

One `matrixx.jsonc` enabling RTK and setting a DCP profile, the two keys most sessions start with:

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",

  // L1: compress bash output (opt-in)
  "rtk": {
    "enabled": true,
    "timeout_ms": 5000
  },

  // L3: prune history on the balanced tier
  "dcp": {
    "enabled": true,
    "default_profile": "balanced"
  },

  // L2: keep the discipline prompt, warn instead of block
  "context_mode": {
    "enabled": true,
    "enforce": false,
    "blocked_tools": ["grep", "glob", "webfetch"]
  }
}
```

Per-layer opt-out goes through `disabled_hooks`, named after `HookNameSchema` in `src/config/schema/hooks.ts`:

```jsonc
{
  "disabled_hooks": [
    // L0 pieces
    "context-window-monitor",
    "compaction-context-injector",
    "context-window-limit-recovery",
    "tool-output-truncator",
    // L1 and L3 bridges
    "rtk-bash-rewriter",
    "compress-watchdog",
    // L2 enforcer
    "context-mode-enforcer"
  ]
}
```

Invalid names fail Zod validation at load. After editing any file under `src/config/schema/`, run `bun run build:schema` to regenerate the published schema.

---

## Tuning recipes

Match the layer mix to your budget:

| Budget | Layer mix | Recommended settings |
|---|---|---|
| Tight (cost first) | L0 + L2 + L1 + `dcp.default_profile: "economy"` (or `brutal`) | `context_mode.enforce: true` so gated tools actually redirect into the sandbox; `truncate_all_tool_outputs: true` |
| Balanced | L0 + L2 + L1 + `balanced` | Defaults plus `rtk.enabled: true`; leave `enforce: false` and rely on warnings |
| Comfort (retention first) | L0 + L2 + `performance` or `ultimate`, L4 Headroom for JSON-heavy work | Keep `enforce: false`, raise `context_warning_threshold` to 0.85; watchdog stays armed at 25% |

---

## Verification and measuring savings

| Capability | Check | Expected |
|---|---|---|
| RTK binary | `rtk --version` | Version string |
| RTK rewrite | Run `git status` through the bash tool with `rtk.enabled: true` | Output arrives as the compressed summary |
| context-mode tools | Call `ctx_stats` in the session | Indexed chunks and source labels appear |
| context-mode doctor | Call `ctx_doctor` | Table of per-check rows, no FAIL left |
| DCP install | `ls ~/.config/opencode/node_modules/@tarquinen/opencode-dcp` | Directory exists |
| DCP profile | `cat ~/.config/opencode/dcp.jsonc` | Contains the active tier's compress block after restart |
| Headroom binary | `headroom --version`, then `headroom doctor` | Version string, all checks pass |
| Headroom tools | Start the proxy, check the tool list | `headroom_retrieve` and `headroom_stats` appear |
| Truncation | Trigger a large read or grep and inspect the output length | Output capped near the configured token limits |
| Compaction injection | Trigger a compaction | Summary includes Goal / Work Completed / Remaining Work |

To measure what a layer actually saves, run the same workload twice, once with the layer off and once with it on, and compare context consumption. Useful counters: `ctx_stats` reports the bytes context-mode kept out of the chat (a per-tool and per-agent breakdown), RTK savings are visible by comparing raw command output with its rewritten summary, and DCP's effect shows up as the gap between raw session length and what the model actually sees. If a layer shows no measurable benefit for your workload, disable it rather than paying its overhead.

### Common issues

| Symptom | Cause and fix |
|---|---|
| No `ctx_*` tools appear | The plugin or MCP registration is missing or stale, and both forms may be registered at once. Keep one form, restart OpenCode |
| `ctx_execute` runs in the wrong project | The MCP registration lacks an explicit `cwd`. Register per project or pin `cwd`; `matrixx doctor` names this as the `context-mode-cwd` check |
| RTK passes original output through | Binary missing from PATH or `binary_path` wrong. Confirm `rtk --version` in the same shell |
| DCP profile not applying | `dcp.jsonc` is written on next startup. Check the install under `~/.config/opencode/node_modules`, `dcp.enabled`, and write permission on `~/.config/opencode/` |
| Watchdog directive never fires | Unknown model windows fail open, so the directive needs a resolvable provider window. Check `dcp.watchdog.enabled` and the percentage keys |
| Headroom tools missing | Proxy not running or `proxyUrl` mismatch. Run `headroom doctor`, then `headroom wrap` |
| `disabled_hooks` entry rejected | The name is not in `HookNameSchema` (`grep-output-truncator` is a common invalid pick) |

---

## Related

- [External dependencies](../getting-started/external-dependencies.md): install, verify, and disable RTK, context-mode, DCP, Headroom, and the memory backends
- [Configuration reference](../reference/configuration.md): every `matrixx.jsonc` key, type, default, effect
- [Hooks architecture](../internals/hooks-architecture.md): how the five hook tiers register and fire
- [Hooks reference](../reference/hooks.md): the full per-hook table, including valid `disabled_hooks` names
