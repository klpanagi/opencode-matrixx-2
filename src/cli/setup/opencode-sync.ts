import { join } from "node:path";
import { getOpenCodeConfigDir } from "../../shared/config/opencode-config-dir";
import { detectOrPreferredConfigFile } from "../../shared/text/jsonc-parser";
import { resolvePluginEntry, updatePluginEntries } from "../install/plugin-entry";
import type { SetupState } from "./types";

const CONTEXT_VARIANTS = ["context-mode", "@tarquinen/context-mode", "opencode-context-mode"];
const DCP_PLUGIN = "@tarquinen/opencode-dcp";

export function resolveOpencodeConfigPath(): { format: "json" | "jsonc" | "none"; path: string } {
  const dir = getOpenCodeConfigDir({ binary: "opencode" });
  return detectOrPreferredConfigFile(join(dir, "opencode"));
}

export function normalizePlugins(state: SetupState): { ensure: string[]; remove: string[] } {
  const ensure: string[] = [];
  const remove: string[] = [];
  if (state.contextMode) {
    ensure.push("context-mode");
    remove.push("@tarquinen/context-mode", "opencode-context-mode");
  } else {
    remove.push(...CONTEXT_VARIANTS);
  }
  if (state.dcp.enabled) ensure.push(DCP_PLUGIN);
  return { ensure, remove };
}

export async function syncOpencodePlugins(
  state: SetupState,
  opts: { dryRun: boolean; local?: boolean; cwd?: string },
): Promise<{ path: string; changed: boolean; plugins: string[] }> {
  const cwd = opts.cwd ?? process.cwd();
  const { ensure, remove } = normalizePlugins(state);
  const result = await updatePluginEntries({
    cwd,
    path: resolveOpencodeConfigPath().path,
    local: opts.local === true,
    ensure: [resolvePluginEntry(cwd, { local: opts.local === true }), ...ensure],
    remove,
    dryRun: opts.dryRun,
    backup: true,
  });
  return { path: result.path, changed: result.changed, plugins: result.plugins };
}

export function hasContextModePlugin(plugins: string[]): boolean {
  return CONTEXT_VARIANTS.some((v) => plugins.includes(v));
}
