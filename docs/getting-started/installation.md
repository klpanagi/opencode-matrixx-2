# Installation

> **Audience:** New user
> **See also:** [Overview](./overview.md) for what you get, [CLI guide](../guides/cli.md) for `doctor`, `install --no-tui`, and `setup`, [Configuration reference](../reference/configuration.md) for post-install tuning.

Matrixx installs as an OpenCode plugin. You run one command, the wizard asks which providers you have, and it writes the plugin entry plus a config file. This page covers prerequisites, the interactive install, the non-interactive install for CI and agents, authentication, verification, and uninstall.

---

## Prerequisites

| Requirement | Version | Why | Install |
|-------------|---------|-----|---------|
| **Bun** | 1.4.0 or newer | Runs the `matrixx` CLI; `bunx` is part of Bun | `curl -fsSL https://bun.sh/install \| bash` (see [bun.sh](https://bun.sh)) |
| **OpenCode** | v2, at least 1.0.150 | The host application; `doctor` fails below 1.0.150 | `curl -fsSL https://opencode.ai/install \| bash` (see [opencode.ai/docs](https://opencode.ai/docs)) |
| **Node.js** | any recent version | Checked by `doctor` alongside Bun | [nodejs.org](https://nodejs.org) |
| **Git** | any | Required by most agents | Usually preinstalled |

Verify before installing Matrixx:

```bash
bun --version        # should be >= 1.4.0
opencode --version   # should be >= 1.0.150
node --version
git --version
```

Notes:

- Use `bunx`, not `npx`. The CLI runs on Bun (`#!/usr/bin/env bun`); `npx` runs it under Node and Bun-based features break.
- Optional runtimes come later, not here: Python 3.8+ only matters for skill packs, `uvx` only for the document reader MCP, `tmux` and a browser only for specific tools. `doctor` warns (not fails) when they are missing. See [External dependencies](./external-dependencies.md).

---

## Install (Interactive)

```bash
bunx opencode-matrixx-v2 install
```

The wizard:

1. Checks your prerequisites (Bun version, OpenCode version)
2. Asks which subscriptions and providers you have:
   - Claude Pro/Max (with a `max20` option for 20x usage)
   - OpenAI/ChatGPT Plus
   - Google Gemini
   - GitHub Copilot
   - OpenCode Zen
   - Z.ai Coding Plan
3. Writes the plugin entry to `~/.config/opencode/opencode.jsonc`
4. Generates `~/.config/opencode/matrixx.jsonc` with model assignments matched to your answers

The plugin entry is the bare package name `"opencode-matrixx-v2"`, resolved through npm on each OpenCode start. You never need a version pin unless you want one.

---

## Install (Non-Interactive)

For CI pipelines, Docker images, or when an LLM agent performs the setup, skip the wizard and pass your subscriptions as flags:

```bash
bunx opencode-matrixx-v2 install --no-tui \
  --claude=<yes|no|max20> \
  --openai=<yes|no> \
  --gemini=<yes|no> \
  --copilot=<yes|no> \
  --opencode-zen=<yes|no> \
  --zai-coding-plan=<yes|no>
```

Every flag accepts `yes` or `no`; `--claude` also accepts `max20`. Unanswered flags are treated the same way the wizard would treat a "no".

Examples:

```bash
# Claude Max with 20x usage, plus Gemini
bunx opencode-matrixx-v2 install --no-tui --claude=max20 --openai=no --gemini=yes --copilot=no --opencode-zen=no --zai-coding-plan=no

# Only ChatGPT Plus, no Anthropic
bunx opencode-matrixx-v2 install --no-tui --claude=no --openai=yes --gemini=no --copilot=no --opencode-zen=no --zai-coding-plan=no

# Only GitHub Copilot
bunx opencode-matrixx-v2 install --no-tui --claude=no --openai=no --gemini=no --copilot=yes --opencode-zen=no --zai-coding-plan=no
```

If you answer `no` to Anthropic, Morpheus falls down its model chain and runs degraded. Warn your user before choosing that path.

Related flags, useful in automation:

| Flag | Effect |
|------|--------|
| `--dry-run` | Print what would change without writing |
| `--yes`, `-y` | Accept defaults without prompting |
| `--skip-presets` | Skip the preset questions |
| `--local` | Register a `file://` path to a local checkout instead of the npm package |
| `--json` | Machine-readable output |
| `--verbose` | More detail in output |

`bunx opencode-matrixx-v2 setup` runs the standalone wizard (provider selection and config writing) without touching the install step. You rarely need it separately.

---

## Local Development Install

If you are working on the Matrixx source itself:

```bash
git clone https://github.com/klpanagi/opencode-matrixx-2.git
cd opencode-matrixx-2
bun install
bun run build
```

Then point OpenCode at the built output. Either run:

```bash
bunx opencode-matrixx-v2 install --local
```

or add the path by hand to `~/.config/opencode/opencode.jsonc`:

```jsonc
{
  "plugin": ["file:///ABSOLUTE/PATH/opencode-matrixx-2/dist/index.js"]
}
```

Use an absolute path. Restart OpenCode after each rebuild so it picks up the new `dist/`.

---

## Authenticate

Matrixx uses the providers you have logged into OpenCode with. Run interactive login for each provider you actually have:

### Anthropic (Claude)

```bash
opencode auth login
# Select Anthropic → Claude Pro/Max → OAuth in browser
```

### Google Gemini

The Gemini path uses the antigravity plugin. Add it next to Matrixx in `~/.config/opencode/opencode.jsonc`:

```jsonc
{
  "plugin": ["opencode-matrixx-v2", "opencode-antigravity-auth@latest"]
}
```

See [opencode-antigravity-auth](https://github.com/NoeFabris/opencode-antigravity-auth) for the full model configuration, then:

```bash
opencode auth login
# Select Google → OAuth with Google (Antigravity)
```

### GitHub Copilot

```bash
opencode auth login
# Select GitHub → OAuth
```

### OpenCode Zen and Z.ai

Both authenticate through `opencode auth login` as well; select the provider in the same menu.

Check what is logged in at any time:

```bash
opencode auth list
```

---

## Verify

```bash
bunx opencode-matrixx-v2 doctor
```

Expected output: **no FAIL lines**. WARN lines for missing optional providers or tools are fine.

`doctor` checks these categories:

| Category | What it checks |
|----------|----------------|
| `installation` | OpenCode version and plugin registration |
| `configuration` | `matrixx.jsonc` validity |
| `authentication` | `~/.local/share/opencode/auth.json` (written by `opencode auth login`) plus provider env vars; warns if some are missing, fails only if none are |
| `dependencies` | Bun, Node.js, Git, Python3; warns when some are missing |
| `integrations` | context-mode, DCP, RTK, Headroom, tmux, Docker, MCP wiring |
| `tools` | ast-grep, Gitleaks, PyMuPDF, Playwright (all optional) |

Useful variants:

```bash
bunx opencode-matrixx-v2 doctor --json                    # machine-readable
bunx opencode-matrixx-v2 doctor --category authentication # one category only
```

Two more sanity checks:

```bash
# The plugin entry must be present in the OpenCode config
cat ~/.config/opencode/opencode.jsonc

# The CLI binary answers
bunx opencode-matrixx-v2 --help
matrixx skill list   # if the `matrixx` bin is on your PATH
```

Then restart OpenCode so it loads the plugin, and run a redpill prompt:

```
rp summarize how this repo is structured
```

If the agent responds with the Matrixx working method instead of a plain answer, the plugin is live. Full details on that mode: [Overview](./overview.md).

---

## Uninstalling

### 1. Remove the plugin entry

Edit `~/.config/opencode/opencode.json` (or `.jsonc`) and remove the Matrixx entry from the `plugin` array. It may appear as `"opencode-matrixx-v2"`, the v1 name `"opencode-matrixx"`, the legacy `"matrixx"`, any of those with a `@version` suffix, or a `file://` path if you installed locally.

With `jq` (note: `jq` does not parse JSONC comments, so run this on a plain `opencode.json`):

```bash
# Strips the current and legacy plugin names, with or without version pins.
# NOTE: this does not strip file:// local-dev entries; remove those by hand.
jq '.plugin = [.plugin[] | select(
        . != "opencode-matrixx-v2"
        and (startswith("opencode-matrixx-v2@") | not)
        and . != "opencode-matrixx"
        and (startswith("opencode-matrixx@") | not)
        and . != "matrixx"
        and (startswith("matrixx@") | not)
    )]' \
    ~/.config/opencode/opencode.json > /tmp/oc.json && \
    mv /tmp/oc.json ~/.config/opencode/opencode.json
```

### 2. Remove configuration files (optional)

```bash
# User config
rm -f ~/.config/opencode/matrixx.json ~/.config/opencode/matrixx.jsonc

# Project config, if the repo has one
rm -f .opencode/matrixx.json .opencode/matrixx.jsonc
```

### 3. Verify removal

```bash
cat ~/.config/opencode/opencode.jsonc   # no matrixx entry left
opencode --version
```

Restart OpenCode. No Matrixx agents should appear in the agent list, and `rp` in a prompt should behave like plain text.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `could not determine executable to run for package opencode-matrixx` | Stale Bun cache or the old pre-1.x package name | `bun pm cache rm && bunx opencode-matrixx-v2@latest --help` |
| `doctor` reports `No API providers configured` after `opencode auth login` | Auth storage read issue in older releases | `bunx opencode-matrixx-v2@latest doctor`; check `opencode auth list` and `~/.local/share/opencode/auth.json` |
| Plugin not loading in OpenCode | Plugin entry points to a deleted `file://` path | Re-run `bunx opencode-matrixx-v2 install` without `--local`; confirm `cat ~/.config/opencode/opencode.jsonc` shows `"opencode-matrixx-v2"` |
| Config looks ignored | You have both `opencode.json` and `opencode.jsonc` and edited the wrong one | Keep one file; OpenCode and `doctor` both read either, but the plugin entry must live in the file OpenCode actually loads |
| `bunx` not found | Bun not installed or not in PATH | `curl -fsSL https://bun.sh/install \| bash`, then reopen the shell |
| `npx opencode-matrixx-v2` fails | `npx` runs under Node, the CLI needs Bun | Use `bunx opencode-matrixx-v2` |
| OpenCode below 1.0.150 | Outdated host | `curl -fsSL https://opencode.ai/install \| bash` |
| Bun below 1.4.0 | Outdated Bun | `bun upgrade` or reinstall from [bun.sh](https://bun.sh) |

If `doctor` still fails after these steps, collect the evidence and compare against the checklist above:

```bash
bunx opencode-matrixx-v2 doctor --json
opencode auth list
cat ~/.config/opencode/opencode.jsonc
head -20 ~/.local/share/opencode/auth.json
```

---

## What Happens After Install

The installer changed exactly two things:

1. `~/.config/opencode/opencode.jsonc`: the `plugin` array now includes `opencode-matrixx-v2`
2. `~/.config/opencode/matrixx.jsonc`: per-agent and per-category model assignments

Everything else (task storage in `.matrixx/tasks/`, plans in `.matrixx/plans/`, project-scoped config in `matrixx.jsonc`) is created lazily inside your projects when the agents first run.

## Next steps

- [Overview](./overview.md): the three-tier team and the two working modes
- [External dependencies](./external-dependencies.md): optional companions (context-mode, DCP, RTK, skill packs) and how to verify or disable them
- [Configuration reference](../reference/configuration.md): every `matrixx.jsonc` key, type, and default
- [CLI guide](../guides/cli.md): the full `matrixx` command surface
- [Orchestration](../guides/orchestration.md): what the agent team does once the plugin is live
- [Documentation index](../README.md): the full doc tree
