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

function configDir(): string {
  return getOpenCodeConfigDir({ binary: "opencode" });
}

export const INSTALL_SPECS: InstallSpec[] = [
  {
    dep: "dcp",
    argv: ["npm", "install", "@tarquinen/opencode-dcp", "--prefix", configDir()],
    requires: "npm",
    network: true,
    timeoutMs: 120000,
    verifyPath: join(configDir(), "node_modules", "@tarquinen", "opencode-dcp", "package.json"),
  },
  {
    dep: "ast-grep",
    argv: ["bun", "add", "-g", "@ast-grep/cli"],
    requires: "bun",
    network: true,
    timeoutMs: 120000,
    verify: ["ast-grep", "--version"],
  },
  {
    dep: "markitdown",
    argv: ["uvx", "--from", "markitdown[all]", "markitdown", "--version"],
    requires: "uvx",
    network: true,
    timeoutMs: 180000,
    verify: ["uvx", "--from", "markitdown[all]", "markitdown", "--version"],
  },
  {
    dep: "playwright",
    argv: ["npx", "playwright", "install"],
    requires: "npx",
    network: true,
    timeoutMs: 300000,
    optIn: true,
    verify: ["playwright", "--version"],
  },
];
