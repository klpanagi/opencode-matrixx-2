import { existsSync } from "node:fs"
import { basename } from "node:path"
import { z } from "zod"
import { countPlanProgressFromContent } from "../../features/mission-state"
import { measurePlanBytes } from "../../features/mission-state/constants"
import { atomicWrite, ensurePlanDir, upsertMetadataComment } from "../../features/mission-state/plan-storage"
import { validatePlanContract, validatePlanContractStrict } from "../../features/plan-contract"
import type { MatrixxContext } from "../../plugin/tool/context"
import { defineTool, type MatrixxToolDefinition } from "../../shared/tool/define-tool"
import { getGitHead } from "../handoff/git"
import { MAX_PLAN_FILE_BYTES } from "./constants"
import { planContractViolationPayload, planSizeExceededFields } from "./error-codes"
import { resolveDirectory, validatePlanFilePath } from "./types"

export function createPlanCreateTool(ctx?: MatrixxContext, cap: number = MAX_PLAN_FILE_BYTES): MatrixxToolDefinition {
  return defineTool("plan_create", {
    description: `Create a new plan file under .matrixx/plans/*.md.\nValidated via isAllowedFile(join(directory,PLANS_DIR), filePath) + .md + kebab-case.\nUses atomicWrite (.tmp.pid+rename) + upsertMetadataComment. Warns if file already exists.\nStrict plan contract enforced before write: the 10 canonical H2 sections in order, non-empty Global Constraints and Review Focus, required task subfields, and at least one numbered task. Violations return { error: "plan_contract_violation", message, errors } and write nothing.`,
    args: {
      filePath: z.string().describe("Path to plan file (must be inside .matrixx/plans, kebab-case .md)"),
      content: z.string().describe("Markdown content for the plan"),
    },
    execute: async (args, context) => {
      try {
        const filePath = args.filePath as string
        const content = args.content as string
        if (typeof content !== "string") {
          return JSON.stringify({ error: "validation_error", message: "content is required" })
        }
        const directory = resolveDirectory(context, ctx)
        const validation = validatePlanFilePath(filePath, directory)
        if ("error" in validation) {
          return JSON.stringify({ error: "invalid_file_path", message: validation.error, stateRoot: directory })
        }
        const resolved = validation.resolved
        ensurePlanDir(directory)
        if (existsSync(resolved)) {
          return JSON.stringify({
            error: "file_exists",
            message: `Plan file already exists: ${resolved}. Use plan_read + plan_update to modify.`,
            filePath: resolved,
          })
        }
        const contract = validatePlanContract(content, cap)
        const id = basename(resolved, ".md")
        const sessionId = (context as unknown as Record<string, unknown>)?.sessionID as string | undefined ?? "unknown"
        const { total, completed } = countPlanProgressFromContent(content)
        const gitHead = await getGitHead(directory)
        const meta = {
          id,
          updatedAt: new Date().toISOString(),
          sessionId,
          todoTotal: total,
          todoCompleted: completed,
          ...(gitHead ? { gitHead: { sha: gitHead.sha, ...(gitHead.branch ? { branch: gitHead.branch } : {}) } } : {}),
        }
        const contentWithMeta = upsertMetadataComment(content, meta)
        const byteLength = measurePlanBytes(contentWithMeta)
        if (byteLength > cap) {
          return JSON.stringify({
            error: "size_exceeded",
            ...planSizeExceededFields(byteLength, cap),
          })
        }
        const strict = validatePlanContractStrict(content, cap)
        if (!strict.ok) {
          return planContractViolationPayload(strict.errors)
        }
        const ok = atomicWrite(resolved, contentWithMeta)
        if (!ok) {
          return JSON.stringify({ error: "write_failed", message: `Failed to write ${resolved}` })
        }
        return JSON.stringify({
          success: true,
          filePath: resolved,
          message: `Created plan ${resolved}`,
          warnings: contract.warnings,
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return JSON.stringify({ error: "internal_error", message })
      }
    },
  })
}
