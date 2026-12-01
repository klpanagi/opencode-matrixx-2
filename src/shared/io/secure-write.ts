import { statSync, writeFileSync } from "node:fs"

const OWNER_ONLY = 0o600

/**
 * Mode for a `.bak.<ISO>` copy: owner-only (0600), or the source file's own mode
 * when it grants nothing beyond owner read/write. Backups carry secrets like
 * API keys, so they must never end up world-readable via the default umask.
 */
export function backupMode(sourcePath: string): number {
  try {
    const source = statSync(sourcePath).mode & 0o777
    return (source & ~OWNER_ONLY) === 0 ? source : OWNER_ONLY
  } catch {
    return OWNER_ONLY
  }
}


/** Write `data` to a backup path using the source file's secure mode. */
export function writeBackupFile(backupPath: string, data: string, sourcePath: string): void {
  writeFileSync(backupPath, data, { mode: backupMode(sourcePath) })
}
