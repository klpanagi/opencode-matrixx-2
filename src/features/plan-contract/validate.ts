/**
 * Plan Contract — Validator (content-string only; no file I/O).
 *
 * Always warn-only: drift is reported as advisory warnings and `ok` stays true
 * unless a hard `error` exists. There is no fail mode — see validatePlanContract.
 * Task-line regexes come from mission-state (never re-declared).
 *
 * PARSING LIVES IN `./parse`. This file is the ADVISORY POLICY over the facts
 * the parser produces; it is the only place allowed to decide `ok` is false.
 */
import { formatCompletionWarning, resolvePlanCompletion } from "../../features/mission-state/completion"
import { MAX_PLAN_FILE_BYTES, measurePlanBytes } from "../../features/mission-state/constants"
import { countPlanProgressFromContent } from "../../features/mission-state/storage"
import { findAppendixStart } from "./appendix"
import { CANONICAL_SECTIONS, OPTIONAL_TASK_SUBFIELDS, REQUIRED_TASK_SUBFIELDS } from "./constants"
import { parsePlanFrontMatter } from "./front-matter"
import {
  collectHeadings,
  type Heading,
  isApproachingSizeCap,
  largestSection,
  normalizeSectionTitle,
  parsePlanContract,
  parsePlanTasks,
} from "./parse"
import { PlanContractSchema } from "./schema"
import type { PlanContractError, PlanContractResult, PlanContractStrictResult, PlanContractWarning, PlanTask } from "./types"

export type { HashlineAnchors, Heading } from "./parse"
// Re-exported so this module's public surface is unchanged by the extraction.
export { collectHeadings, normalizeSectionTitle, parsePlanContract, parsePlanTasks } from "./parse"

/** Tolerant `**<Label>**` + optional `(...)` + optional closing `**:` matcher. */
function buildSubfieldRe(label: string): RegExp {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(`^\\s*\\*\\*\\s*${escaped}(?:\\s*\\([^)]*\\))?\\s*\\*?\\*?\\s*:?`, "i")
}

interface MissingSubfield {
  task: PlanTask
  label: string
}

function findMissingSubfields(lines: string[], tasks: PlanTask[], headings: Heading[]): MissingSubfield[] {
  const missing: MissingSubfield[] = []
  const optional = new Set<string>([...OPTIONAL_TASK_SUBFIELDS])
  for (let i = 0; i < tasks.length; i++) {
    const task = tasks[i]
    if (!task) continue
    const start = task.line - 1
    let end = lines.length
    const nextTask = tasks[i + 1]
    if (nextTask) end = Math.min(end, nextTask.line - 1)
    const nextHeading = headings.find((heading) => heading.index > start)
    if (nextHeading) end = Math.min(end, nextHeading.index)
    const body = lines.slice(start + 1, end)
    for (const label of REQUIRED_TASK_SUBFIELDS) {
      if (optional.has(label)) continue
      const re = buildSubfieldRe(label)
      if (!body.some((line) => re.test(line))) missing.push({ task, label })
    }
  }
  return missing
}

// New subfields/sections flow through automatically: this loop iterates REQUIRED_TASK_SUBFIELDS and the section loop iterates CANONICAL_SECTIONS, so grammar additions need no new check code — advisory warnings only, never blocking.
function appendMissingSubfieldWarnings(
  lines: string[],
  tasks: PlanTask[],
  headings: Heading[],
  warnings: PlanContractWarning[],
): void {
  for (const { task, label } of findMissingSubfields(lines, tasks, headings)) {
    warnings.push({
      code: "missing_subfield",
      message: `Task ${task.n} is missing required subfield "**${label}**"`,
      line: task.line,
    })
  }
}

/**
 * A `PlanContractSchema` mismatch is ADVISORY. The schema describes what the
 * parser produces; a mismatch is a diagnostic about this code, never grounds
 * for rejecting a plan a user wrote. `ok` is computed from `errors` alone.
 */
function pushSchemaWarnings(content: string, warnings: PlanContractWarning[]): void {
  const result = PlanContractSchema.safeParse(parsePlanContract(content))
  if (result.success) return
  for (const issue of result.error.issues) {
    warnings.push({
      code: "contract_schema_mismatch",
      message: `Parsed contract violates PlanContractSchema at ${issue.path.join(".") || "<root>"}: ${issue.message}`,
    })
  }
}

/**
 * The size advisory, attributed to the section to trim.
 *
 * A bare byte total says "too big"; the per-section breakdown says WHICH
 * section. `largestSection` walks the same `collectNamedRegions` primitive the
 * section index uses, so the two cannot disagree about where a section ends.
 */
function buildSizeCapWarning(content: string, cap: number = MAX_PLAN_FILE_BYTES): PlanContractWarning {
  const planBytes = measurePlanBytes(content)
  const largest = largestSection(content)
  const attribution = largest
    ? ` Largest top-level section: "## ${largest.text}" (${largest.bytes} bytes).`
    : ""
  return {
    code: "approaching_size_cap",
    message: `Plan is at ${planBytes}/${cap} bytes (advisory).${attribution}`,
  }
}

/**
 * Validate plan content against the canonical section contract.
 *
 * PERMANENTLY ADVISORY: section findings are warnings and never block. A
 * hard-fail mode was removed deliberately — it would turn authoring guidance
 * into a rejection and invite edit-retry loops over plans that were never
 * wrong. Do not reintroduce it; `errors` is reserved for empty content.
 */
export function validatePlanContract(content: string, cap: number = MAX_PLAN_FILE_BYTES): PlanContractResult {
  const warnings: PlanContractWarning[] = []
  const errors: string[] = []
  if (content.trim().length === 0) errors.push("Plan content is empty")
  const lines = content.split("\n")
  const headings = collectHeadings(lines)
  const appendixIndex = findAppendixStart(content)
  const visible = headings.filter((heading) => appendixIndex === -1 || heading.index < appendixIndex)
  const canonical = CANONICAL_SECTIONS.map(normalizeSectionTitle)

  for (const section of CANONICAL_SECTIONS) {
    const normalized = normalizeSectionTitle(section)
    if (!visible.some((heading) => heading.normalized === normalized)) {
      warnings.push({ code: "missing_section", message: `Missing canonical section "## ${section}"` })
    }
  }

  let lastCanonicalIndex = -1
  for (const heading of visible) {
    const canonicalIndex = canonical.indexOf(heading.normalized)
    if (canonicalIndex === -1) {
      warnings.push({
        code: "unknown_top_level_section",
        message: `Unknown top-level section "## ${heading.normalized}"`,
        line: heading.line,
      })
      continue
    }
    if (canonicalIndex < lastCanonicalIndex) {
      warnings.push({
        code: "section_out_of_order",
        message: `Section "## ${heading.normalized}" appears out of canonical order`,
        line: heading.line,
      })
    }
    lastCanonicalIndex = canonicalIndex
  }

  const tasks = parsePlanTasks(content)
  const progress = countPlanProgressFromContent(content)
  // Overlay (read-only): checkbox AND-gate vs front-matter status. Counts above
  // are untouched; a mismatch only appends a warn-only advisory. Plans without
  // front-matter skip the overlay (nothing authoritative to agree with).
  const frontMatter = parsePlanFrontMatter(content)
  if (frontMatter !== null) {
    const completionWarning = formatCompletionWarning(resolvePlanCompletion(content, frontMatter))
    if (completionWarning !== null) {
      warnings.push({ code: "completion_mismatch", message: completionWarning })
    }
  }
  if (progress.needsTriage || tasks.length === 0) {
    warnings.push({ code: "no_numbered_tasks", message: "Plan has no numbered tasks; it needs triage" })
  }
  appendMissingSubfieldWarnings(lines, tasks, headings, warnings)


  if (isApproachingSizeCap(content, cap)) {
    warnings.push(buildSizeCapWarning(content, cap))
  }
  pushSchemaWarnings(content, warnings)

  return { ok: errors.length === 0, warnings, errors }
}

const REQUIRED_NONEMPTY_SECTIONS = ["Global Constraints", "Review Focus"] as const

function pushEmptyRequiredSectionErrors(lines: string[], visible: Heading[], errors: PlanContractError[]): void {
  for (const section of REQUIRED_NONEMPTY_SECTIONS) {
    const normalized = normalizeSectionTitle(section)
    const headingIndex = visible.findIndex((candidate) => candidate.normalized === normalized)
    if (headingIndex === -1) continue
    const heading = visible[headingIndex]
    if (!heading) continue
    const next = visible[headingIndex + 1]
    const body = lines.slice(heading.index + 1, next ? next.index : lines.length)
    if (body.join("\n").trim().length === 0) {
      errors.push({
        code: "empty_section",
        message: `Canonical section "## ${section}" must have non-empty body content`,
        line: heading.line,
      })
    }
  }
}

function appendMissingSubfieldErrors(
  lines: string[],
  tasks: PlanTask[],
  headings: Heading[],
  errors: PlanContractError[],
): void {
  for (const { task, label } of findMissingSubfields(lines, tasks, headings)) {
    errors.push({
      code: "missing_subfield",
      message: `Task ${task.n} is missing required subfield "**${label}**"`,
      line: task.line,
    })
  }
}

/**
 * Validate plan content against the strict write-time contract.
 *
 * Unlike the advisory {@link validatePlanContract}, every violation here is
 * fatal: the 10 canonical H2 sections must be present in canonical order,
 * Global Constraints and Review Focus must have body content, every numbered
 * task must declare the required subfields (optional ones exempt), at least one
 * numbered task must exist, and content must fit within the byte cap.
 */
export function validatePlanContractStrict(
  content: string,
  cap: number = MAX_PLAN_FILE_BYTES,
): PlanContractStrictResult {
  const errors: PlanContractError[] = []
  if (content.trim().length === 0) {
    errors.push({ code: "empty_plan", message: "Plan content is empty" })
    return { ok: false, errors }
  }
  const bytes = measurePlanBytes(content)
  if (bytes > cap) {
    errors.push({ code: "plan_too_large", message: `Plan exceeds ${cap} bytes (${bytes}/${cap})` })
  }
  const lines = content.split("\n")
  const headings = collectHeadings(lines)
  const appendixIndex = findAppendixStart(content)
  const visible = headings.filter((heading) => appendixIndex === -1 || heading.index < appendixIndex)
  const canonical = CANONICAL_SECTIONS.map(normalizeSectionTitle)

  for (const section of CANONICAL_SECTIONS) {
    const normalized = normalizeSectionTitle(section)
    if (!visible.some((heading) => heading.normalized === normalized)) {
      errors.push({ code: "missing_section", message: `Missing canonical section "## ${section}"` })
    }
  }

  let lastCanonicalIndex = -1
  for (const heading of visible) {
    const canonicalIndex = canonical.indexOf(heading.normalized)
    if (canonicalIndex === -1) continue
    if (canonicalIndex < lastCanonicalIndex) {
      errors.push({
        code: "section_out_of_order",
        message: `Section "## ${heading.normalized}" appears out of canonical order`,
        line: heading.line,
      })
    }
    lastCanonicalIndex = canonicalIndex
  }

  pushEmptyRequiredSectionErrors(lines, visible, errors)

  const tasks = parsePlanTasks(content)
  if (tasks.length === 0) {
    errors.push({ code: "no_numbered_tasks", message: "Plan has no numbered tasks" })
  }
  appendMissingSubfieldErrors(lines, tasks, headings, errors)

  return { ok: errors.length === 0, errors }
}
