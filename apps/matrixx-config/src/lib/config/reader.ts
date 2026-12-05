import { invoke } from "@tauri-apps/api/core";

import { parseJsoncSafe } from "./utils/jsonc";

export interface ReadResult<T> {
  data: T | null;
  errors: Array<{ message: string; offset: number; length: number }>;
  source: "tauri" | "fetch" | "browser" | "error";
  /** True when the file does not exist on disk (not an error). */
  missing: boolean;
  /** Raw file text, kept so writes can preserve comments. */
  raw: string;
}

function inTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Read a configuration file.
 *
 * Resolution order:
 * 1. Tauri `invoke('read_config', { path })` — production desktop mode
 * 2. `fetch(path)` — only when `allowFetch` is explicitly enabled
 *
 * Inside Tauri a command error is a real failure and is propagated. Outside
 * Tauri an absolute filesystem path cannot be fetched, so the result is a
 * clean "browser preview" (missing) instead of a 404.
 */
export async function readConfigFile<T = Record<string, unknown>>(
  path: string,
  options: { allowFetch?: boolean } = {},
): Promise<ReadResult<T>> {
  const desktop = inTauriRuntime();

  try {
    const content = await invoke<string | null>("read_config", { path });
    if (content === null || content === undefined) {
      return {
        data: null,
        errors: [],
        source: "tauri",
        missing: true,
        raw: "",
      };
    }
    if (content.trim().length === 0) {
      return {
        data: {} as T,
        errors: [],
        source: "tauri",
        missing: false,
        raw: content,
      };
    }

    const parsed = parseJsoncSafe<T>(content);
    return {
      data: parsed.data,
      errors: parsed.errors,
      source: parsed.data !== null ? "tauri" : "error",
      missing: false,
      raw: content,
    };
  } catch (err) {
    if (desktop) {
      return {
        data: null,
        errors: [
          {
            message: `read_config failed: ${err instanceof Error ? err.message : String(err)}`,
            offset: 0,
            length: 0,
          },
        ],
        source: "error",
        missing: false,
        raw: "",
      };
    }
    if (!options.allowFetch) {
      return {
        data: null,
        errors: [],
        source: typeof window === "undefined" ? "error" : "browser",
        missing: true,
        raw: "",
      };
    }
  }

  try {
    const response = await fetch(path);
    if (response.status === 404) {
      return {
        data: null,
        errors: [],
        source: "fetch",
        missing: true,
        raw: "",
      };
    }
    if (!response.ok) {
      return {
        data: null,
        errors: [],
        source: "error",
        missing: false,
        raw: "",
      };
    }

    const content = await response.text();
    const parsed = parseJsoncSafe<T>(content);
    return {
      data: parsed.data,
      errors: parsed.errors,
      source: parsed.data !== null ? "fetch" : "error",
      missing: false,
      raw: content,
    };
  } catch {
    return {
      data: null,
      errors: [
        {
          message:
            "Cannot read config file (Tauri unavailable and fetch failed)",
          offset: 0,
          length: 0,
        },
      ],
      source: "error",
      missing: false,
      raw: "",
    };
  }
}

export function readMatrixxConfig(
  path: string,
  options: { allowFetch?: boolean } = {},
): Promise<ReadResult<Record<string, unknown>>> {
  return readConfigFile<Record<string, unknown>>(path, options);
}
