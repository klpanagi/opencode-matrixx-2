import { z } from "zod";
import type { MatrixxConfig } from "../../config/schema";
import { resolveActivePlanName } from "../../features/mission-state/active-plan-link";
import {
  acquireLockWithRetry,
  getTaskDir,
  migrateLegacyTasksIfNeeded,
  refreshLock,
  TaskLockUnavailableError,
} from "../../features/task-storage/storage";
import { maybeSyncTaskToPlans } from "../../hooks/plan-persister/task-sync";
import type { MatrixxContext } from "../../plugin/tool/context";
import { log } from "../../shared/runtime/logger";
import { stateRootFromToolContext } from "../../shared/session/state-root"
import { defineTool, type MatrixxToolDefinition } from "../../shared/tool/define-tool";
import { createOneTask } from "./create-one";
import type {
  CreatedTaskSummary,
  TaskCreateInput,
  TaskCreateItemError,
  TaskObject,
} from "./types";
import { TaskCreateBatchInputSchema, TaskCreateInputSchema } from "./types";

type ParseOutcome =
  | { mode: "invalid"; message: string }
  | { mode: "single"; input: TaskCreateInput }
  | { mode: "batch"; items: TaskCreateInput[]; errors: TaskCreateItemError[] }

const SINGLE_TASK_KEYS = Object.keys(TaskCreateInputSchema.shape)
const BATCH_KEYS = Object.keys(TaskCreateBatchInputSchema.shape)

export function createTaskCreateTool(
  config: Partial<MatrixxConfig>,
  ctx?: MatrixxContext,
): MatrixxToolDefinition {
  return defineTool("task_create", {
    description: `[TRACKING — local progress record only. Spawns nothing, executes nothing.]
Create a new task with auto-generated ID and threadID recording.

Auto-generates T-{uuid} ID, records threadID from context, sets status to "pending".
Always returns the same envelope: { tasks: [{ id, subject }], errors: [{ index, message }] }.

**BATCH FORM:** pass \`items\` (a non-empty array) instead of the top-level fields to
create several tasks in one call. Items are processed in order, so a repeated subject
inside one batch deduplicates against the item before it. An item that fails validation
fails alone: it lands in \`errors\` with its \`index\` and the rest still create.
\`status\` is NOT accepted here — use task_update to change status.

**IMPORTANT - Dependency Planning for Parallel Execution:**
Use \`blockedBy\` to specify task IDs that must complete before this task can start.
Calculate dependencies carefully to maximize parallel execution:
- Tasks with no dependencies can run simultaneously
- Only block a task if it truly depends on another's output
- Minimize dependency chains to reduce sequential bottlenecks

Do NOT confuse with delegation: task_create only records a checklist item — it does NOT spawn an agent and no work gets done. To have another agent do work, use the native subagent tool (with agent/description/prompt/load_skills). The legacy task delegation tool was removed; see docs/internals/subagent-runtime.md.`,
    args: {
      subject: z.string().optional().describe("Task subject (required outside batch form)"),
      description: z.string().optional().describe("Task description"),
      activeForm: z.string().optional().describe("Active form (present continuous)"),
      metadata: z
        .record(z.string(), z.unknown())
        .optional()
        .describe("Task metadata"),
      blockedBy: z
        .array(z.string())
        .optional()
        .describe("Task IDs blocking this task"),
      blocks: z
        .array(z.string())
        .optional()
        .describe("Task IDs this task blocks"),
      repoURL: z.string().optional().describe("Repository URL"),
      parentID: z.string().optional().describe("Parent task ID"),
      priority: z
        .enum(["low", "medium", "high"])
        .optional()
        .describe("Importance marker stored with the task; no reader acts on it yet"),
      items: z
        .array(
          z.object({
            subject: z.string(),
            description: z.string().optional(),
            activeForm: z.string().optional(),
            metadata: z.record(z.string(), z.unknown()).optional(),
            blockedBy: z.array(z.string()).optional(),
            blocks: z.array(z.string()).optional(),
            repoURL: z.string().optional(),
            parentID: z.string().optional(),
            priority: z.enum(["low", "medium", "high"]).optional(),
          }),
        )
        .optional()
        .describe("Batch form: one entry per task to create, processed in order"),
    },
    execute: async (args, context) => {
      return handleCreate(args, config, ctx, context);
    },
  });
}

function parseCreateArgs(args: Record<string, unknown>): ParseOutcome {
  if (Object.hasOwn(args, "items")) {
    const unknownKey = Object.keys(args).find((key) => !BATCH_KEYS.includes(key));
    if (unknownKey) {
      return { mode: "invalid", message: `Unrecognized key in batch form: ${unknownKey}` };
    }
    const parsed = TaskCreateBatchInputSchema.safeParse(args);
    if (!parsed.success) {
      return { mode: "invalid", message: parsed.error.message };
    }
    const items: TaskCreateInput[] = [];
    const errors: TaskCreateItemError[] = [];
    parsed.data.items.forEach((item, index) => {
      const result = TaskCreateInputSchema.safeParse(item);
      if (result.success) {
        items.push(result.data);
      } else {
        errors.push({ index, message: result.error.message });
      }
    });
    return { mode: "batch", items, errors };
  }

  const unknownKey = Object.keys(args).find((key) => !SINGLE_TASK_KEYS.includes(key));
  if (unknownKey) {
    return { mode: "invalid", message: `Unrecognized key: ${unknownKey}` };
  }
  const parsed = TaskCreateInputSchema.safeParse(args);
  if (!parsed.success) {
    return { mode: "invalid", message: parsed.error.message };
  }
  return { mode: "single", input: parsed.data };
}

async function handleCreate(
  args: Record<string, unknown>,
  config: Partial<MatrixxConfig>,
  ctx: MatrixxContext | undefined,
  context: { sessionID: string },
): Promise<string> {
  try {
    const parsed = parseCreateArgs(args)
    if (parsed.mode === "invalid") {
      return JSON.stringify({ error: "validation_error", message: parsed.message })
    }

    const directory = stateRootFromToolContext(context, ctx)

    try {
      migrateLegacyTasksIfNeeded(config, directory)
    } catch (error) {
      log(`[task-create] Legacy task migration failed, task creation continues`, {
        directory,
        error: String(error),
      })
    }

    const taskDir = getTaskDir(config, directory)
    const lock = await acquireLockWithRetry(taskDir)
    // INVARIANT (Task 5): never proceed on an unacquired lock — no fallthrough writes.
    if (!lock.acquired) {
      log(`[task-create] lock contention, write skipped`, { taskDir })
      throw new TaskLockUnavailableError(taskDir)
    }

    const activePlanName = resolveActivePlanName(directory)
    const stampPlanLink = (input: TaskCreateInput): TaskCreateInput => {
      if (!activePlanName) return input
      const existing = input.metadata?.planName
      if (typeof existing === "string" && existing.length > 0) return input
      return { ...input, metadata: { ...(input.metadata ?? {}), planName: activePlanName } }
    }
    const inputs = (parsed.mode === "batch" ? parsed.items : [parsed.input]).map(stampPlanLink)
    const errors: TaskCreateItemError[] = parsed.mode === "batch" ? [...parsed.errors] : []
    const tasks: CreatedTaskSummary[] = []
    const created: TaskObject[] = []

    try {
      for (const input of inputs) {
        const one = createOneTask({ input, taskDir, directory, threadID: context.sessionID })
        if (one.outcome === "created") {
          if (lock.ownerId) {
            const refreshed = refreshLock(taskDir, lock.ownerId)
            if (!refreshed.ok) {
              log(`[task-create] lock refresh failed`, { taskDir, error: refreshed.error.message })
            }
          }
          created.push(one.task)
          tasks.push({ id: one.task.id, subject: one.task.subject })
        } else {
          tasks.push({ id: one.id, subject: one.subject, deduplicated: true })
        }
      }
      for (const task of created) {
        if (lock.ownerId) {
          const refreshed = refreshLock(taskDir, lock.ownerId)
          if (!refreshed.ok) {
            log(`[task-create] lock refresh failed`, { taskDir, error: refreshed.error.message })
          }
        }
        try {
          await maybeSyncTaskToPlans({ directory, task, config })
        } catch (error) {
          log(`[task-create] Plan sync failed, task kept`, { id: task.id, error: String(error) })
        }
      }
    } finally {
      lock.release();
    }

    return JSON.stringify({ tasks, errors });
  } catch (error) {
    if (error instanceof TaskLockUnavailableError) {
      throw error;
    }
    if (error instanceof z.ZodError) {
      return JSON.stringify({ error: "validation_error", message: error.message });
    }
    return JSON.stringify({ error: "internal_error" });
  }
}
