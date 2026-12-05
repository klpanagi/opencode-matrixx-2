import { invoke } from "@tauri-apps/api/core";
import { type ValidationError, validateConfig } from "./validator";
import { patchJsonc, stringifyJsonc } from "./utils/jsonc";

export interface WriteResult {
  success: boolean;
  errors: ValidationError[];
  /** Serialized text that was (or would be) written. */
  content?: string;
}

/**
 * Serialize the config, preserving comments from `originalRaw` when given.
 * Changed top-level subtrees are rewritten; untouched keys keep their
 * comments and formatting.
 */
export function serializeConfig(
  data: Record<string, unknown>,
  originalRaw?: string,
): string {
  if (originalRaw && originalRaw.trim().length > 0) {
    return patchJsonc(originalRaw, data);
  }
  return stringifyJsonc(data);
}

/**
 * Validate, serialize (comment-preserving when possible), then write via Tauri.
 * The Rust writer rotates up to three `.bak.N` backups automatically.
 */
export async function writeConfigFile(
  path: string,
  data: Record<string, unknown>,
  originalRaw?: string,
): Promise<WriteResult> {
  const validation = validateConfig(data);
  if (!validation.ok) {
    return { success: false, errors: validation.errors };
  }

  const content = serializeConfig(data, originalRaw);

  try {
    await invoke("write_config", { path, content });
    return { success: true, errors: [], content };
  } catch (err) {
    return {
      success: false,
      errors: [
        {
          path: "",
          message: `Write failed: ${err instanceof Error ? err.message : String(err)}`,
        },
      ],
      content,
    };
  }
}
