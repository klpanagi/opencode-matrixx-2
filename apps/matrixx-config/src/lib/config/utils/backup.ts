import { invoke } from "@tauri-apps/api/core";

export interface BackupInfo {
  path: string;
  index: number;
  modifiedMs?: number;
}

interface RustBackupEntry {
  path: string;
  index: number;
  modified_ms?: number | null;
}

/**
 * List the `<file>.bak.N` generations the Rust writer keeps (0 = newest).
 * Returns an empty list outside Tauri or when no backups exist.
 */
export async function listBackups(filePath: string): Promise<BackupInfo[]> {
  try {
    const rows = await invoke<RustBackupEntry[]>("list_backups", {
      path: filePath,
    });
    return rows
      .map((row) => ({
        path: row.path,
        index: row.index,
        modifiedMs: row.modified_ms ?? undefined,
      }))
      .sort((a, b) => a.index - b.index);
  } catch {
    return [];
  }
}

/** Restore backup `index` over the original file. */
export async function restoreBackup(
  filePath: string,
  index: number,
): Promise<void> {
  await invoke("restore_backup", { path: filePath, index });
}
