/**
 * Golden corpus for the in-process rtk rewriter (ruling 3).
 *
 * Every `expected` value was captured once from real `rtk rewrite <command>`
 * output (rtk 0.43.0, exit code 3). The corpus is the bench ELIGIBLE_COMMANDS
 * set minus every RTK_PASSTHROUGH_COMMANDS head, plus the ruling-3 additions
 * (git status/diff/log, ls, cat, grep, rg, find, wc, head, tail, du, df, ps).
 *
 * Bare `cat`, `grep`, `rg`, `find`, `head` and `tail` make `rtk rewrite` exit 1
 * (no rewrite), so they are not table rows; `rewriteInProcess` returns null for
 * them and the behaviour is asserted in `in-process-rewrite.test.ts`.
 */
import { IN_PROCESS_PINNED_VERSION } from "../../../../src/hooks/rtk-bash-rewriter/constants"

/** rtk release the table was generated from; single-sourced from constants.ts. */
export const PINNED_RTK_VERSION: string = IN_PROCESS_PINNED_VERSION

export interface GoldenRewrite {
  readonly command: string
  readonly expected: string
}

export const GOLDEN: ReadonlyArray<GoldenRewrite> = [
  { command: "git status", expected: "rtk git status" },
  { command: "git log --oneline", expected: "rtk git log --oneline" },
  { command: "ls -al", expected: "rtk ls -al" },
  { command: "cat package.json", expected: "rtk read package.json" },
  { command: "grep foo src", expected: "rtk grep foo src" },
  { command: "rg foo", expected: "rtk rg foo" },
  { command: "find . -name x", expected: "rtk find . -name x" },
  { command: "cargo test", expected: "rtk cargo test" },
  { command: "tsc --noEmit", expected: "rtk tsc --noEmit" },
  { command: "docker ps", expected: "rtk docker ps" },
  { command: "git diff", expected: "rtk git diff" },
  { command: "git log", expected: "rtk git log" },
  { command: "ls", expected: "rtk ls" },
  { command: "wc", expected: "rtk wc" },
  { command: "du", expected: "rtk du" },
  { command: "df", expected: "rtk df" },
  { command: "ps", expected: "rtk ps" },
]
