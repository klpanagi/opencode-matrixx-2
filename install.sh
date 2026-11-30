#!/usr/bin/env bash
#
# Matrixx one-command bootstrap.
#
#   curl -LsSf https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/install.sh | bash
#
# Ensures Bun is available, then hands off to the Matrixx setup wizard.
# Runs unprivileged, writes nothing outside $HOME, and its only network call is https://bun.sh/install.
set -euo pipefail
trap 'echo "install failed (line $LINENO)" >&2; exit 1' ERR

PKG="${MATRIXX_PACKAGE:-opencode-matrixx-v2}"

# --- Platform gate ---------------------------------------------------------
case "$(uname -s)" in
  Darwin*|Linux*) ;;
  *)
    echo "Windows: run bunx ${PKG} setup (see docs/install.md)" >&2
    exit 1
    ;;
esac

# --- Bun presence ----------------------------------------------------------
if ! command -v bun >/dev/null 2>&1; then
  if [ "${MATRIXX_NO_BUN_INSTALL:-0}" = "1" ]; then
    echo "Bun is required but not installed. Install it from https://bun.sh and re-run." >&2
    exit 1
  fi
  echo "Bun not found; installing Bun from https://bun.sh ..."
  curl -fsSL https://bun.sh/install | bash
  export BUN_INSTALL="$HOME/.bun"
  export PATH="$BUN_INSTALL/bin:$PATH"
  if ! command -v bun >/dev/null 2>&1; then
    echo "Bun was installed but is not on PATH. Add \$HOME/.bun/bin to PATH or see https://bun.sh." >&2
    exit 1
  fi
fi

# --- Arguments -------------------------------------------------------------
args=("$@")

# Non-interactive stdin: default every prompt to yes unless already requested.
if [ ! -t 0 ]; then
  has_yes=0
  if [ "${#args[@]}" -gt 0 ]; then
    for arg in "${args[@]}"; do
      if [ "$arg" = "--yes" ] || [ "$arg" = "-y" ]; then
        has_yes=1
      fi
    done
  fi
  if [ "$has_yes" -eq 0 ]; then
    args+=("--yes")
  fi
fi

# --- Local development path ------------------------------------------------
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

want_local=0
if [ "${MATRIXX_LOCAL:-0}" = "1" ]; then
  want_local=1
fi
if [ "${#args[@]}" -gt 0 ]; then
  for arg in "${args[@]}"; do
    if [ "$arg" = "--local" ]; then
      want_local=1
    fi
  done
fi

if [ "$want_local" = "1" ] && [ -f "$SCRIPT_DIR/bin/matrixx.ts" ] && [ -f "$SCRIPT_DIR/src/index.ts" ]; then
  cmd=(bun "$SCRIPT_DIR/bin/matrixx.ts" setup)
  if [ "${#args[@]}" -gt 0 ]; then
    cmd+=("${args[@]}")
  fi
  exec "${cmd[@]}"
fi

# --- Published package -----------------------------------------------------
cmd=(bunx "$PKG" setup)
if [ "${#args[@]}" -gt 0 ]; then
  cmd+=("${args[@]}")
fi
exec "${cmd[@]}"
