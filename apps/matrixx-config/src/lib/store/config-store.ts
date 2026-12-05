import {
  derived,
  get,
  type Readable,
  writable,
  type Writable,
} from "svelte/store";
import type { MatrixxConfig } from "$lib/types";
import { resolveConfigPaths } from "$lib/config/paths";
import { readMatrixxConfig } from "$lib/config/reader";
import { serializeConfig, writeConfigFile } from "$lib/config/writer";
import { type ValidationResult, validateConfig } from "$lib/config/validator";
import {
  type BackupInfo,
  listBackups,
  restoreBackup,
} from "$lib/config/utils/backup";
import { SCHEMA_VERSION } from "$lib/config/schema-version";

type ConfigSource = "tauri" | "fetch" | "browser" | "error";

const DEFAULT_CONFIG: MatrixxConfig = {
  $schema:
    "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",
  experimental: {
    task_system: true,
  },
};

function createDefaultConfig(): MatrixxConfig {
  return structuredClone(DEFAULT_CONFIG);
}

function serialize(data: MatrixxConfig): string {
  return JSON.stringify(data);
}

function createConfigStore() {
  const _config: Writable<MatrixxConfig> = writable(createDefaultConfig());
  const _baseline = writable<string>(serialize(createDefaultConfig()));
  const _raw = writable<string>("");
  const _path = writable<string>("");
  const _exists = writable<boolean>(false);
  const _loading = writable<boolean>(false);
  const _saving = writable<boolean>(false);
  const _error = writable<string | null>(null);
  const _savedAt = writable<string | null>(null);
  const _backups = writable<BackupInfo[]>([]);
  const _source = writable<ConfigSource>("browser");
  const _loaded = writable<boolean>(false);
  const canWrite: Readable<boolean> = derived(
    _source,
    ($source) => $source === "tauri",
  );

  const dirty: Readable<boolean> = derived(
    [_config, _baseline],
    ([$config, $baseline]) => serialize($config) !== $baseline,
  );

  const validation: Readable<ValidationResult> = derived(_config, ($config) =>
    validateConfig($config),
  );

  const jsonPreview: Readable<string> = derived(
    [_config, _raw],
    ([$config, $raw]) => {
      try {
        return serializeConfig($config as Record<string, unknown>, $raw);
      } catch {
        return "{}";
      }
    },
  );

  function getSnapshot(): MatrixxConfig {
    return get(_config);
  }

  async function refreshBackups(path: string): Promise<void> {
    _backups.set(await listBackups(path));
  }

  async function load(): Promise<boolean> {
    _loading.set(true);
    _error.set(null);
    try {
      const inTauri =
        typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
      const paths = await resolveConfigPaths();
      _path.set(paths.matrixxConfig);
      const result = await readMatrixxConfig(paths.matrixxConfig, {
        allowFetch: false,
      });

      if (
        result.source === "error" ||
        (result.data === null && result.errors.length > 0)
      ) {
        const detail = result.errors
          .map((e) => `${e.message}${e.offset ? ` @${e.offset}` : ""}`)
          .join(", ");
        _loaded.set(false);
        _error.set(
          `Could not read ${paths.matrixxConfig}${detail ? `: ${detail}` : ""}`,
        );
        return false;
      }

      const config = result.missing
        ? createDefaultConfig()
        : ((result.data ?? {}) as MatrixxConfig);
      _config.set(config);
      _baseline.set(serialize(config));
      _raw.set(result.raw);
      _exists.set(!result.missing);
      _source.set(inTauri ? result.source : "browser");
      _savedAt.set(null);
      _loaded.set(true);
      await refreshBackups(paths.matrixxConfig);
      return true;
    } catch (err) {
      _loaded.set(false);
      _error.set(
        err instanceof Error
          ? err.message
          : `Failed to load config: ${String(err)}`,
      );
      return false;
    } finally {
      _loading.set(false);
    }
  }

  async function save(): Promise<boolean> {
    _saving.set(true);
    _error.set(null);
    try {
      if (!get(canWrite)) {
        _error.set("Saving requires the Matrixx desktop app (Tauri).");
        return false;
      }
      if (!get(_loaded)) {
        _error.set("Refusing to save: the config was not loaded successfully.");
        return false;
      }
      const path = get(_path);
      if (!path) {
        _error.set("Config path is not resolved");
        return false;
      }

      const result = await writeConfigFile(
        path,
        get(_config) as Record<string, unknown>,
        get(_raw),
      );

      if (!result.success) {
        _error.set(
          result.errors
            .map((e) => (e.path ? `${e.path}: ${e.message}` : e.message))
            .join("\n"),
        );
        return false;
      }

      _raw.set(result.content ?? serialize(get(_config)));
      _baseline.set(serialize(get(_config)));
      _exists.set(true);
      _savedAt.set(new Date().toISOString());
      await refreshBackups(path);
      return true;
    } catch (err) {
      _error.set(
        err instanceof Error
          ? err.message
          : `Failed to save config: ${String(err)}`,
      );
      return false;
    } finally {
      _saving.set(false);
    }
  }

  async function reload(): Promise<void> {
    await load();
  }

  async function restoreBackupVersion(index: number): Promise<boolean> {
    _saving.set(true);
    _error.set(null);
    try {
      const path = get(_path);
      if (!path) return false;
      await restoreBackup(path, index);
      _saving.set(false);
      await load();
      return true;
    } catch (err) {
      _error.set(
        err instanceof Error ? err.message : "Failed to restore backup",
      );
      return false;
    } finally {
      _saving.set(false);
    }
  }

  function reset(): void {
    _config.set(createDefaultConfig());
  }

  function updateConfig(
    updater: (config: MatrixxConfig) => MatrixxConfig,
  ): void {
    _config.update(updater);
  }

  return {
    config: _config,
    path: _path,
    exists: _exists,
    loading: _loading,
    saving: _saving,
    error: _error,
    dirty,
    validation,
    jsonPreview,
    backups: _backups,
    source: _source,
    canWrite,
    savedAt: _savedAt,
    schemaVersion: SCHEMA_VERSION,
    getSnapshot,
    load,
    reload,
    save,
    restoreBackupVersion,
    reset,
    updateConfig,
    subscribe: _config.subscribe,
  };
}

export const configStore = createConfigStore();
