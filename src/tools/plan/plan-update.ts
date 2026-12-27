import { existsSync, readFileSync } from "node:fs"
import { z } from "zod"
import { atomicWrite, atomicWriteDetailed } from "../../features/mission-state/atomic-write"
import { formatCompletionWarning, resolvePlanCompletion } from "../../features/mission-state/completion"
import {
  findAppendixStart,
  type PlanFrontMatter,
  parsePlanFrontMatter,
  serializePlanFrontMatter,
  shouldMigrate,
  validatePlanContract,
  validatePlanContractStrict,
} from "../../features/plan-contract"
import type { MatrixxContext } from "../../plugin/tool/context"
import { defineTool, type MatrixxToolDefinition } from "../../shared/tool/define-tool"
import { applyHashlineEditsWithReport } from "../hashline-edit/edit-operations"
import { canonicalizeFileText, restoreFileText } from "../hashline-edit/file-text-canonicalization"
import { executeHashlineEditTool } from "../hashline-edit/hashline-edit-executor"
import { normalizeHashlineEdits } from "../hashline-edit/normalize-edits"
import { MAX_PLAN_FILE_BYTES } from "./constants"
import { PLAN_ERROR_CODES, planContractViolationPayload, statusTransitionRejectedPayload } from "./error-codes"
import { enforcePlanCap, type PostApplyHook } from "./plan-write-guard"
import { type RawSectionEdit, resolveSectionScopedEdits, sectionWritePayload } from "./section-edit"
import { buildSectionIndex } from "./section-index"
import { locateSectionEntry } from "./section-locate"
import { adjudicate, extractStatusEdit } from "./status-transition"
import { resolveDirectory, validatePlanFilePath } from "./types"

const DEFAULT_FRONT_MATTER: PlanFrontMatter = { status: "pending", revision: 1 }

const MISPLACED_SECTION_FIELDS = ["section", "sectionIndex", "contentHash"] as const

function parseAnchorLine(anchor: string): number | null {
  const match = /^(\d+)#/.exec(anchor)
  return match ? Number.parseInt(match[1] as string, 10) : null
}

/**
 * True when at least one edit targets the canonical region — everything before
 * `## Appendix`, or the whole file when no appendix exists. Appendix-only edits
 * do not trigger front-matter injection.
 */
function editTouchesCanonicalRegion(edits: Array<Record<string, unknown>>, originalContent: string): boolean {
  const appendixIndex = findAppendixStart(originalContent)
  if (appendixIndex === -1) return true
  return edits.some((edit) => {
    if (edit.op === "prepend" && edit.pos === undefined) return true
    const line = typeof edit.pos === "string" ? parseAnchorLine(edit.pos) : null
    return line !== null && line <= appendixIndex
  })
}

export function createPlanUpdateTool(ctx?: MatrixxContext, postApply?: PostApplyHook, cap: number = MAX_PLAN_FILE_BYTES): MatrixxToolDefinition {
  return defineTool("plan_update", {
    description: `Update a plan file under .matrixx/plans/*.md via hashline edits. Delegates to executeHashlineEditTool scoped to PLANS_DIR. Requires LINE#ID anchors, validates file exists. Strict plan contract enforced before write: the 10 canonical H2 sections in order, non-empty Global Constraints and Review Focus, required task subfields, and at least one numbered task; violations return { error: "plan_contract_violation", message, errors } and leave the file byte-identical. Re-validates the advisory contract after the edit (warnings), rejects edits that push the file past ${cap} bytes without persisting, and injects front-matter once when absent. SECTION-SCOPED: an edit may name \`section\` instead of hand-computing line numbers — the target's line range is re-derived from a fresh parse at write time (no line number is ever persisted), and the supplied \`contentHash\` from plan_read gates the section as a whole. A changed section is refused with section_stale naming both hashes; an unknown or renamed id is section_not_found listing the ids this plan has; a repeated section needs sectionIndex.`,
    args: {
      filePath: z.string().describe("Absolute path to the file to edit (must be inside .matrixx/plans, kebab-case .md)"),
      edits: z
        .array(
          z.object({
            op: z.union([z.literal("replace"), z.literal("append"), z.literal("prepend")]).describe("Hashline edit operation mode"),
            pos: z.string().optional().describe("Primary anchor in LINE#ID format. REQUIRED for replace. For a section-scoped edit it must be an absolute anchor of a line INSIDE that section — an anchor outside it is a validation_error. Omitted on a section-scoped append/prepend, the anchor defaults to the section's end (append: after its last non-blank line, so a trailing blank separator survives) or its start (prepend: directly under the heading)"),
            end: z.string().optional().describe("Range end anchor in LINE#ID format; on a section-scoped edit it must also be inside the section"),
            lines: z.union([z.array(z.string()), z.string(), z.null()]).describe("Replacement or inserted lines"),
            section: z.string().optional().describe("Edit inside this section only: a registry id (e.g. 'todos', 'tl-dr'), heading text, or a custom heading's derived id. PRECEDENCE: when section is present it defines the target span, and the span is re-derived from a FRESH parse at write time — pos is then interpreted relative to that span and must fall inside it"),
            sectionIndex: z.number().optional().describe("0-based occurrence index, required ONLY when the named section appears more than once in this plan (repeated H3s). Missing or out of range is a fail-closed validation_error naming the valid range — never a silent first match"),
            contentHash: z.string().optional().describe("The section's contentHash from plan_read(section). Gates the section as a whole: the writer recomputes it from the current text and refuses with section_stale (naming both hashes, writing nothing) on a mismatch. Omit to edit without the gate. It does NOT harden the 1-char per-line anchor check INSIDE the section"),
          }),
        )
        .describe("Array of edit operations to apply. After a section-scoped write the response carries `section` (the first targeted section's recomputed id/level/headingText/startLine/endLine/bytes/contentHash) and `sections` (every section's recomputed startLine/endLine/contentHash)"),
      forceCompletion: z
        .boolean()
        .optional()
        .describe("Explicit human-approved override for a backward plan-status jump (completed -> in_progress, completed -> pending, in_progress -> pending). Forward or same-status jumps never need it. When true a backward jump is honored instead of rejected with status_transition_rejected."),
    },
    execute: async (args, context) => {
      try {
        const filePath = args.filePath as string
        const edits = args.edits as Array<Record<string, unknown>>
        if (!Array.isArray(edits) || edits.length === 0) {
          return JSON.stringify({ error: "validation_error", message: "edits must be a non-empty array" })
        }
        // `section` / `sectionIndex` / `contentHash` are PER-EDIT fields only. A
        // caller that puts them at the top level would otherwise get a successful
        // but UNGATED write — the contentHash gate never consulted — so the
        // misplacement is refused here, before any file is read or edited.
        const misplaced = MISPLACED_SECTION_FIELDS.filter((f) => (args as Record<string, unknown>)[f] !== undefined)
        const topSection = (args as Record<string, unknown>).section
        const topSectionIndex = (args as Record<string, unknown>).sectionIndex as number | undefined
        const topContentHash = (args as Record<string, unknown>).contentHash
        // ADDITIVE forgiveness: a top-level `section` (+ optional contentHash/
        // sectionIndex) folds into section-less edits when it resolves. Anything
        // else stays a fail-closed validation_error before any file is read.
        // Folding covers a top-level `section` ALONE (no top-level contentHash/
        // sectionIndex): it names the target span without a gate, so folding it
        // into each section-less edit is unambiguous. A top-level contentHash or
        // sectionIndex stays fail-closed validation_error — the gate/occurrence
        // must live on the edit it guards (see the misplaced-section suite).
        const foldCandidate =
          misplaced.length > 0 &&
          typeof topSection === "string" &&
          topSection.trim() !== "" &&
          topContentHash === undefined &&
          topSectionIndex === undefined &&
          (edits as Array<Record<string, unknown>>).every((e) => (e as Record<string, unknown>).section === undefined)
        if (misplaced.length > 0 && !foldCandidate) {
          return JSON.stringify({
            error: PLAN_ERROR_CODES.validationError,
            message: `${misplaced.join(" / ")} must be supplied INSIDE an edit object in edits[], not as top-level arguments. Example: edits: [{ op: "replace", pos: "10#AB", lines: [...], section: "todos", contentHash: "<from plan_read(section)>" }]`,
          })
        }
        for (const e of edits) {
          const op = (e as { op?: string }).op
          if (op === "replace" || op === "append" || op === "prepend") {
            const pos = (e as { pos?: string }).pos
            if (op === "replace" && (!pos || typeof pos !== "string" || pos.trim() === "")) {
              return JSON.stringify({ error: "validation_error", message: "replace op requires LINE#ID pos anchor" })
            }
            if ((op === "append" || op === "prepend") && pos !== undefined) {
              if (typeof pos !== "string" || pos.trim() === "") {
                return JSON.stringify({ error: "validation_error", message: `${op} pos must be LINE#ID if provided` })
              }
            }
          }
        }
        const directory = resolveDirectory(context, ctx)
        const validation = validatePlanFilePath(filePath, directory)
        if ("error" in validation) {
          return JSON.stringify({ error: "invalid_file_path", message: validation.error, stateRoot: directory })
        }
        const resolved = validation.resolved
        if (!existsSync(resolved)) {
          return JSON.stringify({ error: "file_not_found", message: `File not found: ${resolved}`, resolved, stateRoot: directory })
        }
        const originalContent = readFileSync(resolved, "utf-8")
        // Top-level folding decision happens AFTER the file is read so a
        // non-resolving top-level section keeps the validation_error shape
        // (distinct from section_not_found) instead of folding into a miss.
        let activeEdits = edits as RawSectionEdit[]
        if (foldCandidate) {
          const probe = locateSectionEntry(buildSectionIndex(originalContent), (topSection as string).trim(), topSectionIndex)
          if ("failure" in probe) {
            return JSON.stringify({
              error: PLAN_ERROR_CODES.validationError,
              message: `${misplaced.join(" / ")} must be supplied INSIDE an edit object in edits[], not as top-level arguments. Example: edits: [{ op: "replace", pos: "10#AB", lines: [...], section: "todos", contentHash: "<from plan_read(section)>" }]`,
            })
          }
          activeEdits = (edits as RawSectionEdit[]).map((e) => ({
            ...e,
            section: (topSection as string).trim(),
            ...(topContentHash !== undefined && e.contentHash === undefined ? { contentHash: topContentHash as string } : {}),
            ...(topSectionIndex !== undefined && e.sectionIndex === undefined ? { sectionIndex: topSectionIndex } : {}),
          }))
        }
        // Section-scoped writes resolve their span from the file as it is RIGHT
        // NOW — a fresh parse per call, never a persisted line number.
        const scoped = resolveSectionScopedEdits(originalContent, activeEdits)
        if (scoped.kind === "error") return JSON.stringify(scoped.body)
        const effectiveEdits = scoped.edits
        // Pre-edit status-transition gate: simulate the write in memory, then
        // adjudicate any front-matter status change. A backward jump is refused
        // here — before any disk write — so the file stays byte-identical.
        try {
          const envelope = canonicalizeFileText(originalContent)
          const normalized = normalizeHashlineEdits(effectiveEdits as never)
          const simulated = applyHashlineEditsWithReport(envelope.content, normalized).content
          const postEditSimulated = restoreFileText(simulated, envelope)
          const injected = shouldMigrate(postEditSimulated) && editTouchesCanonicalRegion(edits, originalContent)
          const proposedNext = injected
            ? `${serializePlanFrontMatter(DEFAULT_FRONT_MATTER)}${postEditSimulated}`
            : postEditSimulated
          const transition = extractStatusEdit(originalContent, proposedNext)
          const forceCompletion = (args as Record<string, unknown>).forceCompletion
          const verdict = adjudicate(transition, {
            forceCompletion: forceCompletion === true,
          })
          if (!verdict.allowed) {
            return statusTransitionRejectedPayload(verdict.from, verdict.to)
          }
          const strict = validatePlanContractStrict(proposedNext, cap)
          // Size refusals stay on the dedicated cap guard (size_exceeded/trim_required).
          const contractErrors = strict.errors.filter((entry) => entry.code !== "plan_too_large")
          if (contractErrors.length > 0) {
            return planContractViolationPayload(contractErrors)
          }
        } catch {
          // Simulation-only failure (e.g. hash mismatch): fall through to the
          // real executor so it reports the authoritative error.
          void 0
        }
        const result = await executeHashlineEditTool({ filePath: resolved, edits: effectiveEdits as never }, context as never)
        if (!result.startsWith("Updated")) {
          return result
        }
        // The edit is on disk but the cap has not been checked yet. Everything
        // from here to the persist is inside the guard: a throw in this window
        // would otherwise leave an over-cap (and under pre-T15, unreadable)
        // plan behind. `settled` is the commit flag — it is set on EVERY path
        // that has already reached a decision, so the `finally` restores only
        // an UNDECIDED write and never a committed one.
        let settled = false
        try {
          postApply?.()
          const postEditContent = readFileSync(resolved, "utf-8")
          const frontMatterInjected = shouldMigrate(postEditContent) && editTouchesCanonicalRegion(edits, originalContent)
          const finalContent = frontMatterInjected
            ? `${serializePlanFrontMatter(DEFAULT_FRONT_MATTER)}${postEditContent}`
            : postEditContent
          // The ONLY cap check and the ONLY rollback on the write path; the
          // hashline and section-scoped modes both arrive here.
          const verdict = enforcePlanCap(resolved, originalContent, finalContent, cap)
          if (verdict.kind === "rolled-back") {
            // The guard performs no write of its own; leaving `settled` false
            // makes the finally below the single rollback to the pre-edit bytes.
            return verdict.payload
          }
          if (finalContent !== postEditContent) {
            const persisted = atomicWriteDetailed(resolved, finalContent)
            if (!persisted.ok) {
              return JSON.stringify({
                error: "write_failed",
                message: `Failed to persist plan ${resolved}: ${persisted.reason}`,
                filePath: resolved,
                reason: persisted.reason,
              })
            }
          }
          const { warnings } = validatePlanContract(finalContent, cap)
          // Warn-only completion mismatch (Task 6): verdict from resolvePlanCompletion.
          // Never blocks (success stays true) and never auto-flips status.
          const completionFrontMatter = parsePlanFrontMatter(finalContent)
          const completionMessage =
            completionFrontMatter === null
              ? null
              : formatCompletionWarning(resolvePlanCompletion(finalContent, completionFrontMatter))
          settled = true
          return JSON.stringify({
            success: true,
            filePath: resolved,
            message: `Updated ${resolved}`,
            warnings,
            frontMatterInjected,
            // Every section hash is RECOMPUTED from the persisted text.
            ...(scoped.sectionIds.length === 0 ? {} : sectionWritePayload(finalContent, scoped.sectionIds)),
            ...(completionMessage === null
              ? {}
              : {
                completionWarning: {
                  mismatch: true,
                  // Fix hint lives here (not in completion.ts): flip status via plan_update.
                  message: `${completionMessage} Fix: flip status via plan_update (or finish the checkboxes).`,
                },
              }),
          })
        } finally {
          if (!settled) atomicWrite(resolved, originalContent)
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return JSON.stringify({ error: "internal_error", message })
      }
    },
  })
}
