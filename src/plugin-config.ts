import * as fs from "node:fs";
import * as path from "node:path";
import { type MatrixxConfig, MatrixxConfigSchema } from "./config";
import {
  loadAgentsFile,
  mergeFileAndInlineAgents,
  resolveAgentsFilePath,
} from "./config/agents-file-loader";
import { migrateMatrixxConfig } from "./config/migrations/model-migration";
import { applyActivePreset } from "./config/preset-applier";
import {
  loadPresetsFile,
  mergeFileAndInlinePresets,
  resolvePresetsFilePath,
} from "./config/preset-file-loader";
import { warnDeprecatedBackgroundTaskKeys } from "./config/schema/background-task-deprecation";
import {
  addConfigLoadError,
  ConfigError,
  deepMerge,
  detectConfigFile,
  getOpenCodeConfigDir,
  log,
  parseJsonc,
} from "./shared";
import { migrateHookNames } from "./shared/migration/hook-names";
import {
  migrateCommandNames,
  migrateSkillNames,
} from "./shared/migration/retired-names";

interface DisabledNameSpec {
  field: "disabled_hooks" | "disabled_skills" | "disabled_commands"
  label: string
  migrate: (names: string[]) => { migrated: string[]; changed: boolean; removed: string[] }
}

const DISABLED_NAME_SPECS: readonly DisabledNameSpec[] = [
  { field: "disabled_hooks", label: "hooks", migrate: migrateHookNames },
  { field: "disabled_skills", label: "skills", migrate: migrateSkillNames },
  { field: "disabled_commands", label: "commands", migrate: migrateCommandNames },
]

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string")
}

function sanitizeDisabledField(
  raw: Record<string, unknown>,
  spec: DisabledNameSpec,
): Record<string, unknown> {
  const value = raw[spec.field]
  if (!isStringArray(value)) return raw
  const result = spec.migrate(value)
  if (!result.changed) return raw
  if (result.removed.length > 0) {
    log(`Removed retired ${spec.label} from ${spec.field}:`, result.removed)
  }
  return { ...raw, [spec.field]: result.migrated }
}

function sanitizeDisabledNames(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  return DISABLED_NAME_SPECS.reduce(
    (current, spec) => sanitizeDisabledField(current, spec),
    raw,
  )
}

let hasWarnedAboutLegacyWebsearchKey = false;

/**
 * Warn-and-ignore shim for the removed `websearch` config key
 * (remove-custom-websearch-mcp plan, T2). Old configs that still set
 * `websearch` keep loading: the key is stripped before Zod parsing and a
 * one-time warning is emitted. Remove in v3.0.
 */
function stripLegacyWebsearchKey(
  raw: Record<string, unknown>,
): Record<string, unknown> {
  if (!("websearch" in raw)) return raw;
  if (!hasWarnedAboutLegacyWebsearchKey) {
    hasWarnedAboutLegacyWebsearchKey = true;
    console.warn(
      "[matrixx] config key `websearch` is removed and now ignored. " +
        "Remove it from your matrixx.json.",
    );
  }
  const { websearch: _removed, ...rest } = raw;
  void _removed;
  return rest;
}

/** Test-only: allow the one-time websearch warning to fire again. */
export function resetLegacyWebsearchWarningForTesting(): void {
  hasWarnedAboutLegacyWebsearchKey = false;
}

export function parseConfigPartially(
  rawConfig: Record<string, unknown>
): MatrixxConfig | null {
  const sanitized = stripLegacyWebsearchKey(sanitizeDisabledNames(rawConfig));
  const fullResult = MatrixxConfigSchema.safeParse(sanitized);
  if (fullResult.success) {
    return fullResult.data;
  }

  const partialConfig: Record<string, unknown> = {};
  const invalidSections: string[] = [];

  for (const key of Object.keys(sanitized)) {
    const sectionResult = MatrixxConfigSchema.safeParse({ [key]: sanitized[key] });
    if (sectionResult.success) {
      const parsed = sectionResult.data as Record<string, unknown>;
      if (parsed[key] !== undefined) {
        partialConfig[key] = parsed[key];
      }
    } else {
      const sectionErrors = sectionResult.error.issues
        .filter((i) => i.path[0] === key)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join(", ");
      if (sectionErrors) {
        invalidSections.push(`${key}: ${sectionErrors}`);
      }
    }
  }

  if (invalidSections.length > 0) {
    log("Partial config loaded — invalid sections skipped:", invalidSections);
  }

  return partialConfig as MatrixxConfig;
}
export function attachFileAgents(config: MatrixxConfig, configPath: string): MatrixxConfig {
  const agentsPath = resolveAgentsFilePath(configPath, config.agents_file);
  const loaded = loadAgentsFile(agentsPath);
  if (loaded.error) {
    addConfigLoadError({ path: agentsPath, error: loaded.error });
  }
  const merged = mergeFileAndInlineAgents(loaded.file, config.agents, config.categories);
  if (merged === undefined) return config;
  return { ...config, agents: merged.agents, categories: merged.categories };
}

function attachFilePresets(config: MatrixxConfig, configPath: string): MatrixxConfig {
  const presetsPath = resolvePresetsFilePath(configPath, config.model_presets_file);
  const loaded = loadPresetsFile(presetsPath);
  if (loaded.error) {
    addConfigLoadError({ path: presetsPath, error: loaded.error });
  }
  const merged = mergeFileAndInlinePresets(loaded.presets, config.model_presets);
  if (merged === undefined) return config;
  return { ...config, model_presets: merged };
}

function loadConfigFromPath(
  configPath: string,
  _ctx: unknown
): MatrixxConfig | null {
  try {
    if (fs.existsSync(configPath)) {
      const content = fs.readFileSync(configPath, "utf-8");
      const rawConfig = stripLegacyWebsearchKey(sanitizeDisabledNames(parseJsonc<Record<string, unknown>>(content)));


      const result = MatrixxConfigSchema.safeParse(rawConfig);

      if (result.success) {
        log(`Config loaded from ${configPath}`, { agents: result.data.agents });
        return migrateMatrixxConfig(attachFileAgents(attachFilePresets(result.data, configPath), configPath));
      }

      const errorMsg = result.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join(", ");
      log(`Config validation error in ${configPath}:`, result.error.issues);
      addConfigLoadError({
        path: configPath,
        error: `Partial config loaded — invalid sections skipped: ${errorMsg}`,
      });

      const partialResult = parseConfigPartially(rawConfig);
      if (partialResult) {
        log(`Partial config loaded from ${configPath}`, { agents: partialResult.agents });
        return migrateMatrixxConfig(attachFileAgents(attachFilePresets(partialResult, configPath), configPath));
      }

      return null;
    }
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    log(`Error loading config from ${configPath}:`, err);
    addConfigLoadError({ path: configPath, error: errorMsg });
  }
  return null;
}

/**
 * Cached view of the 5 `disabled_*` arrays on a `MatrixxConfig` as Sets.
 * Returned by {@link getDisabledSets} so callers can do O(1) membership
 * checks without re-constructing a Set on every read.
 */
interface DisabledSets {
  disabledAgents: Set<string>
  disabledMcps: Set<string>
  disabledHooks: Set<string>
  disabledCommands: Set<string>
  disabledSkills: Set<string>
}

// Module-level WeakMap cache. WeakMap allows GC to collect cached configs
// when no other references exist, preventing memory leaks. Re-assigned (not
// `const`) so `_resetDisabledSetsCacheForTesting` can swap in a fresh map.
let disabledSetsCache: WeakMap<MatrixxConfig, DisabledSets> = new WeakMap()

/**
 * Returns the cached `DisabledSets` view for `config`, constructing and
 * caching it on first access. Callers MUST treat the returned Sets as
 * read-only — they are shared across all readers of the same config.
 */
export function getDisabledSets(config: MatrixxConfig): DisabledSets {
  const cached = disabledSetsCache.get(config)
  if (cached) return cached

  const fresh: DisabledSets = {
    disabledAgents: new Set(config.disabled_agents ?? []),
    disabledMcps: new Set(config.disabled_mcps ?? []),
    disabledHooks: new Set(config.disabled_hooks ?? []),
    disabledCommands: new Set(config.disabled_commands ?? []),
    disabledSkills: new Set(config.disabled_skills ?? []),
  }
  disabledSetsCache.set(config, fresh)
  return fresh
}

/**
 * Test-only: drop all cached `DisabledSets`. WeakMap has no `clear()`,
 * so we replace the map with a fresh one — the old map is GC'd.
 */
export function _resetDisabledSetsCacheForTesting(): void {
  disabledSetsCache = new WeakMap()
}

export function mergeConfigs(
  base: MatrixxConfig,
  override: MatrixxConfig
): MatrixxConfig {
  // Build the 5 dedup Sets once; reuse them for the merged arrays AND the
  // cache so the first `getDisabledSets(merged)` is a hit (zero extra Sets).
  const disabledAgentsSet = new Set([
    ...(base.disabled_agents ?? []),
    ...(override.disabled_agents ?? []),
  ])
  const disabledMcpsSet = new Set([
    ...(base.disabled_mcps ?? []),
    ...(override.disabled_mcps ?? []),
  ])
  const disabledHooksSet = new Set([
    ...(base.disabled_hooks ?? []),
    ...(override.disabled_hooks ?? []),
  ])
  const disabledCommandsSet = new Set([
    ...(base.disabled_commands ?? []),
    ...(override.disabled_commands ?? []),
  ])
  const disabledSkillsSet = new Set([
    ...(base.disabled_skills ?? []),
    ...(override.disabled_skills ?? []),
  ])

  const mergedPresets =
    base.model_presets || override.model_presets
      ? { ...base.model_presets, ...override.model_presets }
      : undefined

  const merged: MatrixxConfig = {
    ...base,
    ...override,
    agents: deepMerge(base.agents, override.agents),
    categories: deepMerge(base.categories, override.categories),
    process: deepMerge(base.process, override.process),
    model_presets: mergedPresets,
    disabled_agents: [...disabledAgentsSet],
    disabled_mcps: [...disabledMcpsSet],
    disabled_hooks: [...disabledHooksSet],
    disabled_commands: [...disabledCommandsSet],
    disabled_skills: [...disabledSkillsSet],
  }

  disabledSetsCache.set(merged, {
    disabledAgents: disabledAgentsSet,
    disabledMcps: disabledMcpsSet,
    disabledHooks: disabledHooksSet,
    disabledCommands: disabledCommandsSet,
    disabledSkills: disabledSkillsSet,
  })

  return merged
}

function resolveConfigPath(baseDir: string, configName: string): string {
  const newBase = path.join(baseDir, "matrixx");
  const newDetected = detectConfigFile(newBase);
  if (newDetected.format !== "none") {
    return newDetected.path;
  }

  const legacyBase = path.join(baseDir, configName);
  const legacyDetected = detectConfigFile(legacyBase);
  if (legacyDetected.format !== "none") {
    log(
      `Deprecation: "${path.basename(legacyDetected.path)}" detected. ` +
        `Rename to "matrixx.json" or "matrixx.jsonc".`
    );
    return legacyDetected.path;
  }

  return `${newBase}.json`;
}

function assertModelsResolvable(config: MatrixxConfig): void {
  const globalModel = config.global_model
  const unresolved: string[] = []

  for (const [name, entry] of Object.entries(config.agents ?? {})) {
    if (entry && !entry.disabled && !entry.model && !globalModel) {
      unresolved.push(`agent "${name}"`)
    }
  }
  for (const [name, entry] of Object.entries(config.categories ?? {})) {
    if (entry && !entry.disabled && !entry.model && !globalModel) {
      unresolved.push(`category "${name}"`)
    }
  }

  if (unresolved.length > 0) {
    throw new ConfigError(
      `Matrixx config error: no model resolved for ${unresolved.join(", ")}. ` +
        `Set an explicit "model" on the entry, define model_presets with an active_preset, ` +
        `or run "bunx opencode-matrixx-v2 setup" to generate a preset from your connected providers.`,
    )
  }
}

export async function loadPluginConfig(
  directory: string,
  ctx: unknown
): Promise<MatrixxConfig> {
  const configDir = getOpenCodeConfigDir({ binary: "opencode" });
  const userConfigPath = resolveConfigPath(configDir, "matrixx");

  const projectDir = path.join(directory, ".opencode");
  const projectConfigPath = resolveConfigPath(projectDir, "matrixx");

  let config: MatrixxConfig =
    loadConfigFromPath(userConfigPath, ctx) ?? {};

  const projectConfig = loadConfigFromPath(projectConfigPath, ctx);
  if (projectConfig) {
    config = mergeConfigs(config, projectConfig);
  }

  // Migrate prefixed models (in-memory only, with deprecation warning).
  config = migrateMatrixxConfig(config);

  // Apply the active model preset (fill-in only — explicit `model` wins over
  // preset defaults; the preset only fills entries that remain without a model).
  config = applyActivePreset(config, config.active_preset)
  if (config.active_preset && config.model_presets?.[config.active_preset]) {
    log("Active model preset applied", { active_preset: config.active_preset });
  }

  warnDeprecatedBackgroundTaskKeys(config.background_task)

  assertModelsResolvable(config)

  log("Final merged config", {
    agents: config.agents,
    disabled_agents: config.disabled_agents,
    disabled_mcps: config.disabled_mcps,
    disabled_hooks: config.disabled_hooks,
  });
  return config;
}
