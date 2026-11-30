# Install Matrixx

Matrixx installs as an OpenCode plugin. `install.sh` is the shortest path: it checks your platform, makes sure Bun is available, then hands off to the interactive setup wizard.

> **Audience:** New user
> **See also:** [Installation](./getting-started/installation.md) for prerequisites and the full wizard walkthrough, [CLI guide](./guides/cli.md) for `setup`, `install`, and `doctor`.

---

## One-command install

```bash
curl -LsSf https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/install.sh | bash
```

The script:

1. Confirms you are on macOS or Linux.
2. Uses your existing Bun, or installs it from [bun.sh](https://bun.sh) when missing.
3. Runs `bunx opencode-matrixx-v2 setup` with your flags.

It runs unprivileged and writes nothing outside `$HOME`. It uses the network to fetch Bun when it is missing and to download the pinned dependencies that setup installs.

Piping the script into `bash` leaves no terminal to prompt on, so the wizard runs non-interactively: it writes your config with defaults but installs **no** dependencies. Pass `--yes` to consent to the optional tool installs (DCP, ast-grep, MarkItDown, Playwright), or install them yourself afterwards.

Then verify and authenticate:

```bash
bunx opencode-matrixx-v2 doctor   # no FAIL = good
opencode auth login               # connect at least one provider
```

Open OpenCode afterwards; Matrixx activates automatically.

---

## Review first

If you prefer to read the script before running it:

```bash
curl -LsSf https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/install.sh -o install.sh
less install.sh        # review
bash install.sh
```

The script is small and does only the three steps above. You can also pass the same flags you would pass to `setup`:

```bash
bash install.sh --dry-run
```

---

## Flags

`install.sh` forwards every argument to `matrixx setup`. When stdin is not a TTY (piped or redirected) the wizard runs non-interactively and writes config with defaults; it installs dependencies only when you pass `--yes`.

| Flag | Effect |
|------|--------|
| `--yes`, `-y` | Accept defaults and install missing dependencies automatically. This is the explicit consent flag: a piped run without it still configures Matrixx, but installs nothing. |
| `--dry-run` | Show the changes the wizard would make without writing them. Use this first on an unfamiliar machine. |
| `--no-install` | Do not run dependency installers. Print the install hints instead so you can run them yourself. |
| `--install-optional` | Also install the opt-in extras such as Playwright. DCP, ast-grep, and MarkItDown are offered by default; unavailable tools are still skipped. |
| `--prewarm` | Run post-install warm-up and validation after configuration is written. Slower, but surfaces problems up front. |
| `--local` | Use the checkout's `bin/matrixx.ts` instead of the published package. See [Local development](#local-development). |
| `--skip-presets` | Skip model preset generation. Useful for headless or CI installs. |

Setup rewrites `matrixx.jsonc` as plain JSON: comments are dropped, but top-level keys it does not own are preserved.

Examples:

```bash
bash install.sh --dry-run                                  # preview only
bash install.sh --yes --skip-presets                       # CI / headless
bash install.sh --yes --install-optional --prewarm         # fully provisioned
bash install.sh --no-install                               # configure, install deps later
```

### Environment variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `MATRIXX_PACKAGE` | `opencode-matrixx-v2` | Package name passed to `bunx`. |
| `MATRIXX_NO_BUN_INSTALL` | unset | Set to `1` to fail instead of installing Bun automatically. |
| `MATRIXX_LOCAL` | unset | Set to `1` for the same behavior as `--local`. |

---

## Windows

`install.sh` is for macOS and Linux only. On Windows, run the setup wizard directly with Bun:

```powershell
bunx opencode-matrixx-v2 setup
bunx opencode-matrixx-v2 doctor
```

The same flags apply (`--yes`, `--dry-run`, `--no-install`, `--install-optional`, `--prewarm`, `--skip-presets`). If Bun is missing, install it from [bun.sh](https://bun.sh).

WSL counts as Linux; run `install.sh` inside the WSL shell.

---

## Local development

To use your working tree instead of the published package:

```bash
git clone https://github.com/klpanagi/opencode-matrixx-2.git
cd opencode-matrixx-2
bun install
bash install.sh --local
```

`--local` (or `MATRIXX_LOCAL=1`) runs `bun bin/matrixx.ts setup`, so edits to `src/` take effect on the next run. If `bin/matrixx.ts` or `src/index.ts` is missing, the script falls back to the published package.

---

## Troubleshooting

**No network / offline install.** `install.sh` needs network only for Bun and for fetching the package. If Bun is already installed and the package is cached, set `MATRIXX_NO_BUN_INSTALL=1` to guarantee the script never attempts a download:

```bash
MATRIXX_NO_BUN_INSTALL=1 bash install.sh --no-install
```

**`uvx` / `markitdown` missing.** These are optional and only needed for `.epub` conversion. `doctor` warns rather than fails. Install `uv` from [astral.sh/uv](https://astral.sh/uv) and re-run `doctor`, or pass `--install-optional`.

**Permission errors.** The script never uses `sudo` and never writes outside `$HOME`. If a command reports `EACCES`, check that `$HOME` and `~/.config/opencode` are owned by your user, and do not run the installer with `sudo`.

**Bun installed but not found.** The Bun installer puts `bun` in `~/.bun/bin`. Add it to your shell profile:

```bash
export BUN_INSTALL="$HOME/.bun"
export PATH="$BUN_INSTALL/bin:$PATH"
```

**Setup ran but OpenCode does not see Matrixx.** Run `bunx opencode-matrixx-v2 doctor`, confirm the plugin entry in `~/.config/opencode/opencode.jsonc`, and restart OpenCode.
