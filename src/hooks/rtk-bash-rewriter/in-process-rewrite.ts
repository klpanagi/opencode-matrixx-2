import { IN_PROCESS_PINNED_VERSION, isSimpleCommand } from "./constants"

export { IN_PROCESS_PINNED_VERSION } from "./constants"

/**
 * Exact `rtk rewrite` results for the ruling-3 golden corpus (rtk 0.43.0).
 *
 * Identity rewrites are omitted: a table miss and a no-op rewrite both return
 * null, which degrades to the spawn path instead of mutating the command.
 */
export const REWRITE_TABLE: ReadonlyMap<string, string> = new Map([
  ["git status", "rtk git status"],
  ["git log --oneline", "rtk git log --oneline"],
  ["ls -al", "rtk ls -al"],
  ["cat package.json", "rtk read package.json"],
  ["grep foo src", "rtk grep foo src"],
  ["rg foo", "rtk rg foo"],
  ["find . -name x", "rtk find . -name x"],
  ["cargo test", "rtk cargo test"],
  ["tsc --noEmit", "rtk tsc --noEmit"],
  ["docker ps", "rtk docker ps"],
  ["git diff", "rtk git diff"],
  ["git log", "rtk git log"],
  ["ls", "rtk ls"],
  ["wc", "rtk wc"],
  ["du", "rtk du"],
  ["df", "rtk df"],
  ["ps", "rtk ps"],
])

/** Row count for bench evidence (`table_size`). */
export const REWRITE_TABLE_SIZE = REWRITE_TABLE.size

/**
 * Rewrite a simple command in-process, or return null to fall back to spawn.
 *
 * Null on: a failed version probe, any version mismatch, a table miss,
 * a non-simple command, or any thrown error. Never returns a wrong answer.
 */
export function rewriteInProcess(command: string, probedVersion: string | null): string | null {
  try {
    if (probedVersion === null || probedVersion !== IN_PROCESS_PINNED_VERSION) return null
    if (!isSimpleCommand(command)) return null
    return REWRITE_TABLE.get(command) ?? null
  } catch {
    return null
  }
}
