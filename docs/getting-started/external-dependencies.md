# External Dependencies

> **Audience:** Operator

Matrixx ships as a single plugin, but several of its features delegate to external tools. This page lists each one: what it does, how to install it, how to verify it, how to disable it, and what breaks when it is missing. Everything here is optional except where noted; Matrixx degrades gracefully when a dependency is absent.

Run `bunx opencode-matrixx-v2 doctor` after installing to check the whole set at once. The related config keys are documented in [Configuration](../reference/configuration.md); the context architecture that ties the first four together is in [Context management](../guides/context-management.md).

| Dependency | Kind | Config key | Default state |
|------------|------|------------|---------------|
| [context-mode](#context-mode) | OpenCode plugin / MCP (`context-mode` npm package) | `context_mode` | Discipline on, enforcement off |
| [DCP](#dcp-dynamic-context-pruning) | OpenCode plugin (`@tarquinen/opencode-dcp`) | `dcp` | Bridge on, plugin must be installed |
| [RTK](#rtk) | Rust CLI (`rtk`) | `rtk` | Off (opt-in) |
| [Headroom](#headroom) | Python CLI + network proxy (`headroom-ai`) | `headroom` | Off (opt-in) |
| [Memory backends](#memory-backends) | Built-in or external OpenCode plugins | `memory` | `off` |
| [uvx / markitdown](#uvx-and-python) | Python tool runner + optional converter | `tool_gating.documents`, `tool_gating.documents_backend` | Optional; MarkItDown (via `uvx`) when available, TypeScript fallback; Python for skill packs |
| [tmux](#tmux) | Terminal multiplexer | `tmux` | Off (opt-in) |
| [Browser automation](#browser-automation) | MCP server or CLI | `browser_automation_engine` | `playwright` |

## context-mode

**What it is.** An npm package (`context-mode`, pinned `2.1.*` in Matrixx's `package.json`) that adds sandbox tools (`ctx_search`, `ctx_index`, `ctx_execute`, `ctx_batch`) backed by a full-text-search store. Large outputs stay out of the model context; agents query the store instead.

**Why Matrixx uses it.** It is layer 2 of the context stack: tool-output sandboxing. Matrixx injects a discipline prompt telling agents to prefer `ctx_*` tools for analysis, and the `context-mode-enforcer` hook can gate the raw tools.

**Install.** Register it in your OpenCode config (project `.opencode/opencode.json` or user `~/.config/opencode/opencode.jsonc`), then restart OpenCode:

```jsonc
{
  // Either form works; do not enable both at once.
  "plugin": ["context-mode"]
}
```

```jsonc
{
  "mcp": {
    "servers": {
      "context-mode": {
        "type": "local",
        "command": ["context-mode"],
        "cwd": "/absolute/path/to/your/project"
      }
    }
  }
}
```

Register per project, or pin `cwd` explicitly: the adapter derives the project directory from the plugin context or the spawn cwd, and a process-global registration without a `cwd` makes `ctx_execute` run in the wrong project. `doctor` warns (`context-mode-cwd`) when the registration lacks one.

**Verify.** In an OpenCode session, run `ctx stats`: you should see tool listings and index stats. `bunx opencode-matrixx-v2 doctor` reports the discipline path and version.

**Disable.** Set `"context_mode": { "enabled": false }` in `matrixx.jsonc` to remove the discipline prompt and the enforcer, or keep the tools but drop the hook with `disabled_hooks: ["context-mode-enforcer"]`.

**Failure mode.** If no `ctx_*` tools are registered, discipline is not injected and the enforcer is inert; everything else works normally. Enforcement never blocks tools that are not there.

## DCP (Dynamic Context Pruning)

**What it is.** The external OpenCode plugin `@tarquinen/opencode-dcp`. It prunes session history in tiers (`economy`, `balanced`, `performance`, `ultimate`), with per-tier compress overrides.

**Why Matrixx uses it.** It is layer 3 of the context stack: history pruning. Matrixx does not implement pruning itself; it owns the tier switch and writes the plugin's config file at startup from `dcp.default_profile` in `matrixx.jsonc`.

**Install.**

```bash
npm install --prefix ~/.config/opencode @tarquinen/opencode-dcp
```

**Verify.**

```bash
ls ~/.config/opencode/node_modules/@tarquinen/opencode-dcp
```

Set `"dcp": { "default_profile": "balanced" }` in `matrixx.jsonc`, restart the session, then check that Matrixx wrote the tier file:

```bash
cat ~/.config/opencode/dcp.jsonc | grep -A2 compress
```

**Disable.** Set `"dcp": { "enabled": false }` in `matrixx.jsonc`. The four built-in tiers and the watchdog (`dcp.watchdog`) are documented in [Configuration](../reference/configuration.md#context-and-memory).

**Failure mode.** If the plugin is not installed under `~/.config/opencode/node_modules`, no pruning happens and `dcp.jsonc` is not written; sessions just run without tiered pruning.

## RTK

**What it is.** A Rust CLI ([rtk-ai/rtk](https://github.com/rtk-ai/rtk)) that rewrites bash command output into compact summaries. Typical savings are 60 to 90 percent on `git`, `npm`, `cargo` and test-runner output.

**Why Matrixx uses it.** It is layer 1 of the context stack: bash output compression. The `rtk-bash-rewriter` hook pipes bash tool output through `rtk` before it enters the context.

**Install.**

```bash
# macOS
brew install rtk-ai/tap/rtk

# Linux
curl -fsSL https://raw.githubusercontent.com/rtk-ai/rtk/main/install.sh | bash
```

**Verify.**

```bash
rtk --version
```

Then set `"rtk": { "enabled": true }` in `matrixx.jsonc`, restart OpenCode, and run a bash command such as `git status`. Compressed output means the hook is active.

**Disable.** Set `"rtk": { "enabled": false }` (the default), or remove the hook with `disabled_hooks: ["rtk-bash-rewriter"]`. `rtk.binary_path` points at a non-`PATH` binary; `rtk.timeout_ms` (1000 to 30000, default 5000) bounds the rewrite subprocess.

**Failure mode.** Without the binary, or when the subprocess times out, bash output falls through unrewritten. The hook never blocks a command.

## Headroom

**What it is.** A network proxy ([headroomlabs-ai/headroom](https://github.com/headroomlabs-ai/headroom), package `headroom-ai`) that compresses LLM traffic before it leaves the machine (`CacheAligner → ContentRouter → CCR`). Agents retrieve compressed content on demand through `headroom_retrieve` and `headroom_stats` tools.

**Why Matrixx uses it.** It is layer 4 of the context stack: proxy compression. Matrixx does not compress anything itself; it detects the proxy, injects retrieval discipline, and exposes `headroom.*` config for proxy URL and scoping.

**Install.**

```bash
# Pick one
uv tool install headroom-ai[all]
pipx install headroom-ai[all]

# Verify
headroom --version
headroom doctor

# Run OpenCode through the proxy (recommended form)
headroom wrap opencode
```

**Verify.** With `headroom wrap opencode` running, set `"headroom": { "enabled": true }` in `matrixx.jsonc` and restart. Matrixx detects the `headroom_*` tools at runtime and injects the retrieval discipline.

**Disable.** Set `"headroom": { "enabled": false }` (the default). Omitting the block entirely also disables it.

**Failure mode.** The bridge is prompt-only, so an absent proxy costs nothing: tools never register, discipline is not injected, and sessions run normally. Native (non-wrap) transport integration is intentionally deferred while upstream compaction stabilizes.

## Memory backends

**What it is.** The `memory.backend` selector picks one of four session-memory providers:

| Backend | Provider | Notes |
|---------|----------|-------|
| `off` (default) | none | Nothing runs. |
| `native` | built-in | JSONL store under `.matrixx/memory/` with deterministic recall quotas. Opt in with `memory.backend: "native"` plus `memory.native.enabled: true`. |
| `lcm` | external plugin `opencode-lcm` | Upstream SQLite/FTS5 build, pinned `84103cca`, 18 `lcm_*` tools. Forces the native hook off. |
| `supermemory` | external plugin `opencode-supermemory` | Needs a `supermemory.jsonc` and the `SUPERMEMORY_API_KEY` env var. Forces the native hook off. |

**Why Matrixx uses it.** Session memory lets agents recall prior sessions. Matrixx owns the native backend and the wiring for the two external ones.

**Install.** Native needs nothing. For the external backends, add the plugin to your OpenCode config and export the API key where required:

```jsonc
// opencode.jsonc
{
  "plugin": ["opencode-lcm"]
}
```

```bash
export SUPERMEMORY_API_KEY="..."   # for memory.backend: "supermemory"
```

**Verify.** Restart and check the tool list: `lcm_*` tools for `lcm`, `supermemory` / `supermemory_recall` for `supermemory`. A missing backend logs a one-time warning naming the plugin to install.

**Disable.** Set `"memory": { "backend": "off" }` or remove the `memory` block. `memory.enabled: true` is a deprecated flat alias that resolves to native with a warning.

**Failure mode.** Exactly one backend runs at a time. With `backend: "lcm"` or `"supermemory"` and the plugin missing, native stays off, the warning fires, and recall is simply unavailable. A backend that is set but whose plugin is absent never silently routes writes to native.

## uvx and Python

**What it is.** Two optional pieces:

- `uvx` (from [uv](https://astral.sh/uv)) runs the optional `markitdown` backend of the native `document_to_markdown` tool. MarkItDown is preferred when available and is the only backend that can read `.epub`.
- Python 3.8+ runs skill-pack scripts (for example `search.py`, `validate_data.py`).

Every supported format converts without `uv` or Python: `document_to_markdown` falls back to a built-in pure-TypeScript backend that is always available. When `uvx` is present, MarkItDown is preferred for all formats (highest fidelity); `.epub` requires MarkItDown and therefore `uvx`.

**Why Matrixx uses them.** The optional `markitdown` backend shells out to `uvx`; skill packs execute their tools as Python subprocesses.

**Install.**

```bash
# uv / uvx — enables MarkItDown (recommended) and is required for .epub
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Python 3.8+ comes from your system packages. Skill packs resolve an interpreter in order: `skill_packs.python_bin`, then `python3`, then `python`, then `py -3` on Windows.

The `markitdown` backend is pinned exactly to `markitdown[pdf,docx,xlsx,pptx]==0.1.9` and executed through `uvx`. The first conversion downloads the pinned wheel set from PyPI (~100 MB), so it is slow and needs network access; later calls reuse the uv cache. MarkItDown is not bundled and is not an npm dependency — `uvx` provisions it lazily on first use.

**Verify.**

```bash
uvx --version
python3 --version   # >= 3.8
bunx opencode-matrixx-v2 doctor   # environment checks (optional-tools: uvx/markitdown)
```

**Disable / configure.** `document_to_markdown` registers on its own when a supported document file exists under the project. To force the tool off, set `"tool_gating": { "documents": false }`. To control the converter, set `tool_gating.documents_backend`: `"auto"` (default; MarkItDown when `uvx` is available, else TypeScript), `"markitdown"` (require MarkItDown; fails if `uvx` is missing), or `"builtin"` (always in-process). Disable individual packs with `skill_packs.disabled_packs`, or all of them with `skill_packs.enabled: false`.

**Failure mode.** Without `uvx`, MarkItDown is skipped and every format except `.epub` still converts via the TypeScript backend. With `documents_backend: "markitdown"` and no `uvx`, or for `.epub` on a machine without `uv`, conversion fails with a "no converter backend available" message. Skill packs without a Python interpreter fail with "No Python interpreter found"; nothing is ever installed automatically.

## tmux

**What it is.** The tmux terminal multiplexer, used to show parallel agents as panes while they work.

**Why Matrixx uses it.** Orchestrator sessions can route worker agents into tmux panes so you can watch progress live. Layouts and pane sizing are configurable.

**Install.** Install the `tmux` package with your system package manager (for example `apt-get install -y tmux` or `brew install tmux`).

**Verify.**

```bash
tmux -V
```

Set `"tmux": { "enabled": true }` in `matrixx.jsonc` and restart; `doctor`'s `tmux-integration` check reports the detected version.

**Disable.** `"tmux": { "enabled": false }` (the default). The `tmux` config block accepts `layout` (`main-vertical`, `main-horizontal`, `tiled`, `even-horizontal`, `even-vertical`), `main_pane_size`, `main_pane_min_width` and `agent_pane_min_width`.

**Failure mode.** With tmux disabled (or not installed), agents run headless as usual; pane visibility is the only thing lost.

## Browser automation

**What it is.** A provider selector for browser-driven skills. Four providers are supported:

| Provider | Backend | Install |
|----------|---------|---------|
| `playwright` (default) | Playwright MCP server (`@playwright/mcp`) | Handled by the OpenCode MCP setup; `doctor` checks for Playwright |
| `agent-browser` | Vercel agent-browser CLI | `bun add -g agent-browser` |
| `dev-browser` | dev-browser skill with persistent browser state | Ships with the skill |
| `playwright-cli` | Playwright CLI (`@playwright/cli`) | Token-efficient CLI alternative |

**Why Matrixx uses it.** Browser skills (web testing, UI automation) need a driver. The selector picks which one, without changing skill code.

**Install.** The default needs nothing beyond the Playwright MCP. For the CLI form:

```bash
bun add -g agent-browser
```

**Verify.** Set `"browser_automation_engine": { "provider": "agent-browser" }` and run a browser skill in a session. `doctor` lists Playwright under its optional tool checks.

**Disable.** No switch is needed; leave the default. Individual browser skills can be removed with `disabled_skills`.

**Failure mode.** Selecting a provider whose CLI is not installed makes the browser skill fail with a missing-command error; switch back to `playwright` or install the CLI.

## Related

- [Configuration](../reference/configuration.md): the config keys referenced above (`context_mode`, `dcp`, `rtk`, `headroom`, `memory`, `tmux`, `browser_automation_engine`).
- [Context management](../guides/context-management.md): the five-layer stack (native, RTK, context-mode, DCP, Headroom) and how the layers complement each other.
- [Installation](./installation.md): plugin install steps and the `doctor` command.
- [CLI guide](../guides/cli.md): all CLI entries, including `doctor --json`.
- [MCPs](../reference/mcps.md): the built-in `context7` server, plus the Retired note for `document_reader`.
- [Hooks](../reference/hooks.md): `context-mode-enforcer`, `rtk-bash-rewriter` and friends.
