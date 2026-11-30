import { join } from "node:path";
import { getOpenCodeConfigDir } from "../../shared/config/opencode-config-dir";
import type { Platform } from "./types";

export type InstallSpec = {
  dep: string;
  argv: string[];
  requires?: string;
  platform?: Platform[];
  optIn?: boolean;
  network: boolean;
  timeoutMs: number;
  verify?: string[];
  verifyPath?: string;
};

// Versions are pinned deliberately: an installer that asks for `latest` runs
// whatever the registry serves that day. Bump these together, with a changelog note.
const DCP_VERSION = "3.2.1";
const AST_GREP_CLI_VERSION = "0.51.3";
const MARKITDOWN_VERSION = "0.1.9";
const PLAYWRIGHT_VERSION = "1.65.1";

/**
 * Build the install spec table. Resolved per call so the OpenCode config dir
 * (OPENCODE_CONFIG_DIR / XDG_CONFIG_HOME) is read from the current environment
 * instead of being frozen at import time.
 */
export function getInstallSpecs(): InstallSpec[] {
  const configDir = getOpenCodeConfigDir({ binary: "opencode" });

  return [
    {
      dep: "dcp",
      argv: ["npm", "install", `@tarquinen/opencode-dcp@${DCP_VERSION}`, "--prefix", configDir],
      requires: "npm",
      network: true,
      timeoutMs: 120000,
      verifyPath: join(configDir, "node_modules", "@tarquinen", "opencode-dcp", "package.json"),
    },
    {
      dep: "ast-grep",
      argv: ["bun", "add", "-g", `@ast-grep/cli@${AST_GREP_CLI_VERSION}`],
      requires: "bun",
      network: true,
      timeoutMs: 120000,
      verify: ["ast-grep", "--version"],
    },
    {
      dep: "markitdown",
      argv: ["uvx", "--from", `markitdown[all]==${MARKITDOWN_VERSION}`, "markitdown", "--version"],
      requires: "uvx",
      network: true,
      timeoutMs: 180000,
      verify: ["uvx", "--from", `markitdown[all]==${MARKITDOWN_VERSION}`, "markitdown", "--version"],
    },
    {
      dep: "playwright",
      argv: ["npx", `playwright@${PLAYWRIGHT_VERSION}`, "install"],
      requires: "npx",
      network: true,
      timeoutMs: 300000,
      optIn: true,
      verify: ["playwright", "--version"],
    },
  ];
}
