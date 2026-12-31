/**
 * Plan Completion Overlay
 *
 * Pure read-only verdict over the single checkbox implementation
 * (`countPlanProgressFromContent` in `storage.ts`, regexes in `constants.ts`).
 * This module NEVER counts checkboxes itself — it imports the counter and
 * applies the ONE canonical completion predicate `isPlanComplete` defined here.
 *
 * Verdict rule: `complete` iff (all boxes checked AND status == "completed").
 * Any checkbox/status disagreement yields `mismatch-warn` (warn-only; the
 * caller surfaces an advisory, never auto-flips). Zero-task plans
 * (`needsTriage`, e.g. humanize 0/4 or dwfinance 0/5 design docs) NEVER
 * verdict-complete — so a gap can never masquerade
 * as done (silent-failure guard).
 */

import { PLAN_STATUS_ORDER } from "../plan-contract/constants"
import { parsePlanFrontMatter } from "../plan-contract/front-matter"
import { readPlanFile } from "./plan-file-read"
import { countPlanProgressFromContent } from "./plan-progress"
import type { PlanProgress } from "./types"

/** Inputs to the completion AND-gate (checkbox counts + front-matter status). */
export interface PlanCompletionGateInput {
  /** Total numbered checkboxes in the plan body. */
  total: number
  /** Checked numbered checkboxes in the plan body. */
  completed: number
  /** Authoritative front-matter `status` value. */
  status: string
  /** Explicit override; when true the gate passes regardless. */
  forceCompletion?: boolean
}

/**
 * Canonical AND-gate vs override rule for plan completion (RUL-3).
 *
 * A plan counts as complete ONLY when it has at least one numbered task,
 * every numbered checkbox is checked, AND `status === "completed"`. Zero-task
 * plans (`total <= 0`) are never complete — they route to human triage. Any
 * mismatch (checked but status lagging, or status completed while boxes remain
 * open) evaluates to false so the caller can surface a WARN advisory — never
 * silently auto-complete. The explicit override flag `{ forceCompletion: true }`
 * overrides the gate and returns true.
 */
export function isPlanComplete(input: PlanCompletionGateInput): boolean {
  if (input.forceCompletion === true) return true
  if (input.total <= 0) return false
  return input.completed === input.total && input.status === "completed"
}

/** Authoritative front-matter status values (subset of plan-contract enum). */
export type FrontMatterStatus = (typeof PLAN_STATUS_ORDER)[number]

/** Minimal front-matter input the overlay reads; never written here. */
export interface CompletionFrontMatter {
  /** Authoritative `status` from front-matter; unknown/absent becomes null. */
  status: string
}

/** Overlay verdict: complete, incomplete, or warn-only disagreement. */
export type CompletionVerdict = "complete" | "incomplete" | "mismatch-warn"

/** Read-only resolution result; checkbox counts are unchanged. */
export interface PlanCompletion {
  /** Checkbox progress from the single counter (imported, never recomputed). */
  checkbox: PlanProgress
  /** Normalized front-matter status, or null when absent/unknown. */
  status: FrontMatterStatus | null
  /** Overlay verdict per the AND-gate rule. */
  verdict: CompletionVerdict
}

function normalizeStatus(raw: string | undefined): FrontMatterStatus | null {
  if (raw === undefined) return null
  return (PLAN_STATUS_ORDER as readonly string[]).includes(raw) ? (raw as FrontMatterStatus) : null
}

/**
 * Resolve plan completion from body checkboxes + front-matter status.
 *
 * Pure and read-only: checkbox counts come from
 * `countPlanProgressFromContent`; the AND-gate delegates to the canonical
 * `isPlanComplete`, which returns false for zero-task plans (RUL-3), so
 * empty/design docs can never report complete.
 */
export function resolvePlanCompletion(
  content: string,
  frontMatter: CompletionFrontMatter | null,
): PlanCompletion {
  //#given body content + optional front-matter
  const checkbox = countPlanProgressFromContent(content)
  const status = frontMatter === null ? null : normalizeStatus(frontMatter.status)

  //#when applying the canonical AND-gate rule (zero-task is never complete)
  const allChecked = checkbox.isComplete
  const gatePass = isPlanComplete({
    total: checkbox.total,
    completed: checkbox.completed,
    status: status ?? "",
  })

  //#then map gate + agreement to the verdict
  if (gatePass) {
    return { checkbox, status, verdict: "complete" }
  }
  const disagrees =
    (allChecked && status !== null && status !== "completed") ||
    (!allChecked && status === "completed") ||
    (allChecked && status === null)
  return { checkbox, status, verdict: disagrees ? "mismatch-warn" : "incomplete" }
}

/**
 * Status-aware completion for plan content.
 *
 * A plan WITH front-matter must satisfy the canonical AND-gate (`status ===
 * "completed"` AND every numbered checkbox checked). Legacy plans without
 * front-matter carry no status, so the checkbox-only `isComplete` stands.
 * A front-matter fence that fails to parse never completes. Zero-task plans
 * are never complete (`isPlanComplete` returns false for total <= 0).
 */
export function isPlanContentComplete(content: string): boolean {
  const checkbox = countPlanProgressFromContent(content)
  if (!/^---\r?\n/.test(content)) {
    return checkbox.isComplete
  }
  const frontMatter = parsePlanFrontMatter(content)
  if (frontMatter === null) {
    return false
  }
  return isPlanComplete({
    total: checkbox.total,
    completed: checkbox.completed,
    status: normalizeStatus(frontMatter.status) ?? "",
  })
}
/** Read a plan file from disk and apply {@link isPlanContentComplete}. */
export function isPlanFileComplete(planPath: string): boolean {
  const content = readPlanFile(planPath)
  if (content === null) return false
  return isPlanContentComplete(content)
}
/**
 * Human-readable advisory for a `mismatch-warn` verdict.
 *
 * result into an existing warning channel only when non-null. Callers that
 * lack front-matter should skip the overlay (nothing authoritative to agree
 * with) and leave the verdict uncomputed.
 * Returns null unless the verdict is `mismatch-warn` — callers spread the
 * result into an existing warning channel only when non-null. Callers that
 * lack front-matter should skip the overlay (nothing authoritative to agree
 * with) and leave the verdict uncomputed.
 * Never throws; never touches checkbox counts.
 */
export function formatCompletionWarning(result: PlanCompletion): string | null {
  if (result.verdict !== "mismatch-warn") return null
  const { completed, total } = result.checkbox
  if (result.checkbox.needsTriage === true) {
    return `Plan reports status "${result.status ?? "unknown"}" with ${total} tasks: design doc needs triage, not completion`
  }
  if (result.status === "completed") {
    return `Plan status is "completed" but checkboxes are ${completed}/${total}: finish the boxes or move status back`
  }
  return `Plan checkboxes are ${completed}/${total} but status is "${result.status ?? "unknown"}": advance status only via human plan_update`
}
