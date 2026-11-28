# CLI Guide

> **Audience:** Operator

The Matrixx CLI ships three equivalent binaries registered in `package.json`: `matrixx`, `opencode-matrixx` (the v1 package name), and `opencode-matrixx-v2`. All point at the same entry (`src/cli/index.ts`, built to `dist/cli.js`). Run it with Bun:

```bash
bunx opencode-matrixx-v2            # prints help
bunx opencode-matrixx-v2 version    # prints the version
```

The npm package is `opencode-matrixx-v2`; `bunx matrixx` also works once the package is installed locally.

## Commands

| Command | Description |
|---------|-------------|
| `install` | Interactive setup wizard (provider selection, API keys, config, plugin registration) |
| `doctor` | Environment diagnostics and health checks |
| `setup` | Standalone setup wizard for dependencies + `matrixx.jsonc` generation |
| `skill` | Manage external skill packs (`add`, `list`, `remove`), see [Skill Packs](skill-packs.md) |
| `version` | Display version information |
| `help` | Display help information |

Global options: `--help, -h` shows help for any command. `--json` means JSON output for `doctor` and machine-readable output for `skill`. Everything else is per-command.

## `install`

Interactive installation tool with a TUI based on `@clack/prompts`. The flow: choose your AI provider (Claude, ChatGPT, or Gemini), enter the API key, generate `opencode.json` / `matrixx.json` config files, and register the Matrixx plugin in OpenCode settings.

```bash
bunx opencode-matrixx-v2 install
```

| Option | Description |
|--------|-------------|
| `--no-tui` | Non-interactive mode without TUI (for CI/CD environments) |
| `--local` | Use local repo `file://` path (dev only) |
| `--verbose` | Display detailed logs |

### Subscription flags (`install --no-tui`)

Preseed provider subscriptions without prompts:

| Flag | Values |
|------|--------|
| `--claude=<yes\|no\|max20>` | Claude subscription |
| `--openai=<yes\|no>` | OpenAI subscription |
| `--gemini=<yes\|no>` | Gemini subscription |
| `--copilot=<yes\|no>` | Muse subscription |
| `--opencode-zen=<yes\|no>` | OpenCode Zen subscription |
| `--zai-coding-plan=<yes\|no>` | ZAI coding plan subscription |

## `doctor`

Diagnoses your environment. Runs 13 checks (`ALL_CHECKS` in `src/cli/doctor/checks/index.ts`) grouped into categories:

```bash
bunx opencode-matrixx-v2 doctor
bunx opencode-matrixx-v2 doctor --json > doctor-report.json
```

| Category | Check items |
|----------|-------------|
| `installation` | OpenCode version (>= 1.0.150), plugin registration status |
| `configuration` | Configuration file validity, JSONC parsing |
| `authentication` | Anthropic, OpenAI, Google API key validity |
| `dependencies` | Bun, Node.js, Git, Python, plus the `skill-packs` check |
| `tools` | Optional tools (ast-grep, Gitleaks, PyMuPDF, Playwright) |
| `integrations` | Headroom, RTK, DCP, context-mode, tmux, Docker, MCP prerequisites |

| Option | Description |
|--------|-------------|
| `--category <name>` | Check one category only (for example `--category authentication`) |
| `--json` | Output results in JSON format |
| `--verbose` | Include detailed information |

Example output:

```
matrixx doctor

┌──────────────────────────────────────────────────┐
│  Matrixx Doctor                                  │
└──────────────────────────────────────────────────┘

Installation
  ✓ OpenCode version: 1.0.155 (>= 1.0.150)
  ✓ Plugin registered in opencode.json

Configuration
  ✓ matrixx.json is valid

Authentication
  ✓ Anthropic API key configured
  ✗ Google API key not found

Dependencies
  ✓ Bun 1.4.4 installed
  ✓ Node.js 23.0.0 installed
  ✓ Git 2.45.0 installed

Summary: 10 passed, 1 warning, 1 failed
```

Use a failing summary line to decide what to fix; the per-check messages carry the fix hints.

## `setup`

Standalone wizard that generates dependencies and `matrixx.jsonc` without the full install flow. Entry: `src/cli/setup/index.ts`.

```bash
bunx opencode-matrixx-v2 setup
bunx opencode-matrixx-v2 setup --yes --dry-run
```

| Option | Description |
|--------|-------------|
| `--yes, -y` | Non-interactive defaults (no prompts, overwrite without asking) |
| `--dry-run` | Preview changes without writing |
| `--skip-presets` | Skip model preset generation (headless/CI) |

When no `model_presets` exist in the target config, setup generates a `default` preset from your connected providers. If no providers are connected, setup aborts with an error telling you to configure a provider first.

## `skill` (skill packs)

Installs, lists, and removes optional externally sourced skill packs. Full reference: [Skill Packs](skill-packs.md).

```bash
matrixx skill add ui-ux-pro-max design-system --allow-network
matrixx skill list
matrixx skill remove brand
```

Exit codes per subcommand: `0` success, `1` runtime failure, `2` usage error, unknown pack, or missing consent.

## Authentication

There is no `auth` subcommand. Authentication is handled in two places:

1. **Install wizard** (`bunx opencode-matrixx-v2 install`) captures provider API keys during setup.
2. **OpenCode's own auth flow** (`opencode auth login`) for provider credentials OpenCode manages directly.

Check status with `bunx opencode-matrixx-v2 doctor --category authentication`.

## Configuration files

The CLI reads configuration from (in priority order):

1. **Project level:** `.opencode/matrixx.jsonc` (preferred) or `.opencode/matrixx.json`
2. **User level:** `~/.config/opencode/matrixx.jsonc` (preferred) or `~/.config/opencode/matrixx.json`

Both formats are JSONC: comments and trailing commas are allowed.

```jsonc
{
  // Agent configuration
  "morpheus_agent": {
    "disabled": false,
    "planner_enabled": true,
  },

  /* Category customization */
  "categories": {
    "construct": {
      "model": "anthropic/claude-sonnet-4-6",
    },
  },
}
```

The full field reference lives in the config schema: `https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json`

## Non-interactive (CI) mode

```bash
# Doctor in CI: JSON output, no TUI (doctor never renders one)
bunx opencode-matrixx-v2 doctor --json > doctor-report.json

# Non-interactive install with preseeded subscriptions
bunx opencode-matrixx-v2 install --no-tui --claude=yes --openai=no

# Non-interactive setup without model presets
bunx opencode-matrixx-v2 setup --yes --skip-presets
```

## Troubleshooting

### "OpenCode version too old"

Doctor reports the OpenCode version check as failed when the installed OpenCode predates 1.0.150. Update OpenCode:

```bash
bun add -g opencode@latest
```

### "Plugin not registered"

Re-run the install wizard to register the Matrixx plugin in OpenCode settings:

```bash
bunx opencode-matrixx-v2 install
```

### Doctor check failures

```bash
# Detailed information
bunx opencode-matrixx-v2 doctor --verbose

# One category only
bunx opencode-matrixx-v2 doctor --category authentication

# Machine-readable for CI
bunx opencode-matrixx-v2 doctor --json
```

### `matrixx skill` unknown

`Unknown command: skill` means the installed CLI release predates skill packs. Upgrade the package or run a local build: `bun dist/cli.js skill ...`. See [Skill Packs](skill-packs.md).

## Uninstall

Remove the plugin entry from your OpenCode config (`opencode.json` / `opencode.jsonc`) and uninstall the npm package:

```bash
bun remove -g opencode-matrixx-v2
```

Packs installed via `matrixx skill remove` clean their own store entries under `<config dir>/matrixx/skill-packs/`.

## CLI source layout

```
src/cli/
├── index.ts              # Main entry (doctor | install | setup | skill | version | help)
├── install/
│   └── index.ts          # @clack/prompts-based TUI installer
├── setup/                # Standalone setup wizard (deps + matrixx.jsonc)
│   ├── index.ts          # executeSetup({ dryRun, yes, skipPresets })
│   ├── prompts.ts        # Interactive prompts
│   ├── preset-wizard.ts  # Model preset generation
│   ├── config-writer.ts  # matrixx.jsonc writer
│   ├── opencode-sync.ts  # opencode.json sync
│   ├── deps.ts           # Dependency checks
│   └── constants.ts      # Setup constants
├── doctor/               # Health check system (13 checks)
│   ├── index.ts          # Doctor command entry
│   ├── types.ts          # DoctorCheck types
│   ├── format.ts         # Output formatting
│   └── checks/           # auth, config, context-mode, dcp, docker,
│                         # headroom, mcp, optional, plugin, rtk,
│                         # runtime, tmux, skill-packs (+ helpers, index)
└── skill/                # Skill pack subcommands (add | list | remove)
```

Config loading lives outside the CLI: Zod schemas in `src/config/schema/`, JSONC parsing in `src/shared/text/jsonc-parser.ts`.

## Related

- [Installation](../getting-started/installation.md), the full first-run walkthrough including the wizard.
- [External Dependencies](../getting-started/external-dependencies.md), the runtime and optional tools `doctor` checks.
- [Skill Packs](skill-packs.md), the `skill` command group in depth.
