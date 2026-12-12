export const RTK_BINARY_NAME = "rtk"
export const DEFAULT_TIMEOUT_MS = 5000
export const RTK_REWRITE_COMMAND = "rewrite"
/**
 * The rtk version the in-process rewrite table was generated from.
 *
 * Single source of truth: the golden fixture imports this value instead of
 * declaring its own literal, and `rewriteInProcess` returns `null` (spawn
 * fallback) whenever the probed version differs.
 */
export const IN_PROCESS_PINNED_VERSION = "0.43.0"
/**
 * Command heads rtk's own classifier ignores outright, so `rtk rewrite` never
 * returns a rewrite for them (rtk 0.43.x `IGNORED_EXACT` / `IGNORED_PREFIXES`).
 * Only consulted for simple commands; see `isSimpleCommand`.
 */
export const RTK_PASSTHROUGH_COMMANDS: ReadonlySet<string> = new Set([
  "awk",
  "bash",
  "case",
  "cd",
  "chmod",
  "chown",
  "cp",
  "cut",
  "echo",
  "export",
  "false",
  "for",
  "if",
  "kill",
  "mkdir",
  "mv",
  "printf",
  "pwd",
  "rm",
  "rtk",
  "sed",
  "set",
  "sh",
  "sleep",
  "sort",
  "source",
  "test",
  "touch",
  "tr",
  "true",
  "type",
  "uniq",
  "unset",
  "wait",
  "which",
  "while",
])
/**
 * Shell syntax that can introduce another command, substitute a command, or
 * change tokenization. Any match keeps the command on the spawn path so an
 * eligible segment can never be missed.
 */
export const SHELL_CONSTRUCT_PATTERN = /[|&;<>()$`\\"'*?[\]{}~!#=\n\r\t]/
export const WHITESPACE = /\s+/
/** First whitespace-separated token; empty when the command is blank. */
export function commandHead(command: string): string {
  return command.trim().split(WHITESPACE, 1)[0] ?? ""
}
/**
 * True only for a single plain command (`rm -rf node_modules`) with no shell
 * operators, substitutions, quotes, redirects, env assignments, or path-prefixed
 * head. Anything else may embed an eligible segment, so it stays on the spawn path.
 */
export function isSimpleCommand(command: string): boolean {
  if (SHELL_CONSTRUCT_PATTERN.test(command)) return false
  const head = commandHead(command)
  return head !== "" && !head.includes("/")
}
/** True when rtk's registry provably never rewrites this simple command. */
export function isPassthroughOnly(command: string): boolean {
  return isSimpleCommand(command) && RTK_PASSTHROUGH_COMMANDS.has(commandHead(command))
}
