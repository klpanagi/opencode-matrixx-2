/**
 * Plan Progress Counting
 *
 * Single content-level checkbox counter shared by `getPlanProgress` and the
 * completion gate. Extracted from `storage.ts` so `completion.ts` can import
 * it without a storage <-> completion cycle.
 */
import {
  NUMBERED_CHECKED_RE,
  NUMBERED_UNCHECKED_RE,
  TOP_CHECKED_RE,
  TOP_UNCHECKED_RE,
} from "./constants"
import type { PlanProgress } from "./types"

/**
 * Count checkbox progress from plan content.
 *
 * Single content-level implementation behind getPlanProgress: numbered
 * task lines (Oracle format) win when present, otherwise all top-level
 * checkboxes count. Indented boxes never count. Do NOT inline checkbox
 * regexes elsewhere — import the Task 2 constants instead.
 *
 * This counter has no front-matter status, so `isComplete` is checkbox-only
 * completeness: at least one task AND all checked (`total > 0 && completed
 * === total`). The canonical `isPlanComplete` adds the status gate. Zero-task
 * plans are never complete (RUL-3) and carry `needsTriage: true`.
 */
export function countPlanProgressFromContent(content: string): PlanProgress {
  // Match markdown checkboxes: - [ ] or - [x] or - [X]
  const uncheckedMatches = content.match(TOP_UNCHECKED_RE) || []
  const checkedMatches = content.match(TOP_CHECKED_RE) || []

  // Prefer numbered task lines (Oracle plan format: "- [ ] 1. Task").
  // Meta/verification checkboxes (Definition-of-Done, Final Checklist) are
  // NOT numbered and must not count toward completion — otherwise a
  // functionally-complete plan never reports isComplete=true. Fall back to
  // all top-level checkboxes when the plan has no numbered tasks
  // (hand-written plans).
  const numberedUnchecked = content.match(NUMBERED_UNCHECKED_RE) || []
  const numberedChecked = content.match(NUMBERED_CHECKED_RE) || []

  const useNumbered = numberedUnchecked.length + numberedChecked.length > 0
  const total = useNumbered
    ? numberedUnchecked.length + numberedChecked.length
    : uncheckedMatches.length + checkedMatches.length
  const completed = useNumbered ? numberedChecked.length : checkedMatches.length

  return {
    total,
    completed,
    isComplete: total > 0 && completed === total,
    needsTriage: total === 0,
  }
}
