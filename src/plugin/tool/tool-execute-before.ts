import {
  disableAssembly,
  enableAssembly,
  isAssemblyDisabled,
} from "../../features/assembly-state"
import { clearMissionState } from "../../features/mission-state"
import {
  disableRedpill,
  enableRedpill,
  getRedpillState,
} from "../../features/redpill-state"
import { getMainSessionID } from "../../features/session-state/state"
import { log } from "../../shared"
import type { SessionContextCarrier } from "../../shared/session/session-context-source"
import type { DomainHooks } from "../setup-domains"
import type { MatrixxContext } from "./context"
import type { SubagentPolicyDeps } from "./subagent-policy"
import { applySubagentPolicy } from "./subagent-policy"

// Module-level regex constants for the slashcommand branches. Precompiled
// once at module load (Task T1.6) so the regex template `.compile()` cost
// (~1us per literal in V8) is paid once instead of per handler invocation.
const LEADING_SLASH_RE = /^\//
const LOOP_COMMAND_RE = /^\/?(matrix-loop|rp-loop)\s*/i
const QUOTED_STRING_RE = /^["'](.+?)["']/
const FLAG_SPLIT_RE = /\s+--/
const MAX_ITERATIONS_RE = /--max-iterations=(\d+)/i
const COMPLETION_PROMISE_RE = /--completion-promise=["']?([^"'\s]+)["']?/i

type WaveHook = (input: never, output: never) => Promise<void>
type WaveHookDescriptor = readonly [name: string, hook: WaveHook | undefined]

export function createToolExecuteBeforeHandler(args: {
  ctx: MatrixxContext & SessionContextCarrier
  hooks: DomainHooks
  subagentPolicy?: SubagentPolicyDeps
}): (
  input: { tool: string; sessionID: string; callID: string },
  output: { args: Record<string, unknown>; message?: string },
) => Promise<void> {
  const { ctx, hooks, subagentPolicy } = args

  // Cache the 15 fast-fail hook function references once at handler
  // creation. Without this, every invocation of the returned handler
  // resolves 16 optional-chain property lookups (`hooks.X?.["..."]?.(...)`)
  // which costs ~1.5us per call in V8. With caching, the per-call path
  // reads the bound reference directly.
  const qualityGateHook = hooks.qualityGate?.["tool.execute.before"]
  const commentCheckerHook = hooks.commentChecker?.["tool.execute.before"]
  const directoryAgentsInjectorHook = hooks.directoryAgentsInjector?.["tool.execute.before"]
  const rulesInjectorHook = hooks.rulesInjector?.["tool.execute.before"]
  const secretLeakGuardHook = hooks.secretLeakGuard?.["tool.execute.before"]
  const envFileWriteGuardHook = hooks.envFileWriteGuard?.["tool.execute.before"]
  const writeExistingFileGuardHook = hooks.writeExistingFileGuard?.["tool.execute.before"]
  const taskEditGuardHook = hooks.taskEditGuard?.["tool.execute.before"]
  const documentReaderGuardHook = hooks.documentReaderGuard?.["tool.execute.before"]
  const softwareDevEnforcementHook = hooks.softwareDevEnforcement?.["tool.execute.before"]
  const knowledgeHubGuardHook = hooks.knowledgeHubGuard?.["tool.execute.before"]
  const knowledgeHubSearchNudgeHook = (hooks as Record<string, { "tool.execute.before"?: (input: unknown, output: unknown) => Promise<void> }>).knowledgeHubSearchNudge?.["tool.execute.before"]
  const docsLookupGuardHook = (hooks as Record<string, { "tool.execute.before"?: (input: unknown, output: unknown) => Promise<void> }>).docsLookupGuard?.["tool.execute.before"]
  const oracleMdOnlyHook = hooks.oracleMdOnly?.["tool.execute.before"]
  const contextModeEnforcerHook = (hooks as Record<string, { "tool.execute.before"?: (input: unknown, output: unknown) => Promise<void> }>).contextModeEnforcer?.["tool.execute.before"]
  const nonInteractiveEnvHook = hooks.nonInteractiveEnv?.["tool.execute.before"]
  const bashFileReadGuardHook = hooks.bashFileReadGuard?.["tool.execute.before"]
  const mouseNotepadHook = hooks.mouseNotepad?.["tool.execute.before"]
  const niobeHookHook = hooks.niobeHook?.["tool.execute.before"]
const rtkBashRewriterHook = hooks.rtkBashRewriter?.["tool.execute.before"]
  const webfetchRedirectGuardHook = hooks.webfetchRedirectGuard?.["tool.execute.before"]

  // Precompute wave-1/wave-2 descriptors once at handler creation so the
  // per-call path iterates fixed tables instead of allocating a wave-1
  // Record + Object.keys/Object.values views and a wave-2 array literal.
  const wave1Descriptors: readonly WaveHookDescriptor[] = [
    ["qualityGate", qualityGateHook],
    ["commentChecker", commentCheckerHook],
    ["directoryAgentsInjector", directoryAgentsInjectorHook],
    ["rulesInjector", rulesInjectorHook],
  ]
  const wave2Descriptors: readonly WaveHookDescriptor[] = [
    ["secretLeakGuard", secretLeakGuardHook],
    ["envFileWriteGuard", envFileWriteGuardHook],
    ["writeExistingFileGuard", writeExistingFileGuardHook],
    ["taskEditGuard", taskEditGuardHook],
    ["documentReaderGuard", documentReaderGuardHook],
    ["knowledgeHubGuard", knowledgeHubGuardHook],
    ["knowledgeHubSearchNudge", knowledgeHubSearchNudgeHook],
    ["docsLookupGuard", docsLookupGuardHook],
    ["oracleMdOnly", oracleMdOnlyHook],
    ["contextModeEnforcer", contextModeEnforcerHook],
  ]
  // Filled and consumed synchronously (no await between fill and Promise.all/
  // allSettled), so concurrent invocations cannot overlap in these slots.
  const wave1PromiseSlots: Array<Promise<void> | undefined> = new Array(wave1Descriptors.length)
  const wave2PromiseSlots: Array<Promise<void> | undefined> = new Array(wave2Descriptors.length)

  return async (input, output): Promise<void> => {
    // webfetch-redirect-guard: MUTATOR + NETWORK (non-blocking, try/catch).
    // Resolves output.args.url before any other hook inspects args; no other
    // before-hook reads the webfetch URL, so running first is order-safe.
    await webfetchRedirectGuardHook?.(input, output)

    // ---------------------------------------------------------------------
    // Fast-fail hooks (Task T1.1: 3-wave parallelization)
    //
    // The hook invocations below are grouped into 3 sequential waves based on
    // their mutation/throwing profile. See `hook-mutation-classification.md`
    // for the full analysis. Waves execute strictly in order (1 -> 2 -> 3);
    // within a wave, hooks run concurrently.
    //
    // Wave 1 (4 hooks): pure READ_ONLY — no mutation, no I/O, no shared state
    //   with other hooks in the wave. Either no-op in tool.execute.before
    //   (directory*, rulesInjector) or only write to a private in-memory Map
    //   keyed by callID (qualityGate, commentChecker). Read-only does NOT mean
    //   "never rejects": one hook's failure is logged and swallowed so it
    //   cannot cancel its siblings or abort the tool call. Wave 2 below stays
    //   fail-fast on purpose.
    for (let index = 0; index < wave1Descriptors.length; index++) {
      wave1PromiseSlots[index] = wave1Descriptors[index][1]?.(input as never, output as never)
    }
    const wave1Outcomes = await Promise.allSettled(wave1PromiseSlots)
    for (let index = 0; index < wave1Outcomes.length; index++) {
      const outcome = wave1Outcomes[index]
      if (outcome.status === "rejected") {
        log("[tool.execute.before] wave-1 hook rejected", {
          hook: wave1Descriptors[index][0],
          tool: input.tool,
          callID: input.callID,
          error: outcome.reason,
        })
      }
    }

    // Wave 2 (9 hooks): fail-fast BLOCKING — each guard throws on a
    //   DIFFERENT condition for a DIFFERENT tool; no two guards fire on
    //   the same input. Use Promise.all (NOT allSettled): the first
    //   rejection short-circuits and propagates immediately. This is
    //   semantically what we want — a BLOCKING guard rejection aborts
    //   the request, and the caller never sees the other hooks' (would-be)
    //   rejections. Switching from allSettled to all also drops the
    //   per-call result-array allocation.
    //
    //    `oracleMdOnly` is BOTH BLOCKING (Wave 2) AND MUTATOR (Wave 3).
    //   It runs here for the BLOCKING behavior, then again in Wave 3 for
    //   the output.args.prompt prepend. The first invocation never mutates
    //   the throw path (throws on BLOCKED_TOOLS usage).
    for (let index = 0; index < wave2Descriptors.length; index++) {
      wave2PromiseSlots[index] = wave2Descriptors[index][1]?.(input as never, output as never)
    }
    await Promise.all(wave2PromiseSlots)

    // Wave 3 (8 hooks): MUTATOR — must run sequentially to preserve
    //   mutation order. Specifically:
  //   - 5 hooks CONCAT to output.args.prompt (oracleMdOnly,
    //     mouseNotepad, niobeHook, subagentPolicy, softwareDevEnforcement). Parallel writes would stomp
    //     each other (both read prompt from the same starting state).
    //   - nonInteractiveEnv REWRITES output.args.command (line 58) and
    //     REPLACES output.message; running it before other mutators is
    //     required so that downstream hooks see the rewritten command.
    //   - The order oracleMdOnly -> mouseNotepad -> niobeHook -> subagentPolicy -> softwareDevEnforcement
    //     is critical: softwareDevEnforcement's prepended <system-reminder> must be
    //     the outermost (closest to the model), oracleMdOnly's
    //     prepended PLANNING_CONSULT_WARNING the innermost (closest to the
    //     user prompt). Reversing the order would change semantics.
    // ---------------------------------------------------------------------
    // Task T5: Wave 2 mutators (e.g. contextModeEnforcer) set `output.message`,
    // but Wave 3 hooks (e.g. bashFileReadGuard) ASSIGN to it, clobbering the
    // earlier text. Capture it after Wave 2 so it can be merged back after Wave 3.
    const preexistingMessage = typeof output.message === "string" ? output.message : undefined

    await rtkBashRewriterHook?.(input, output)
    await nonInteractiveEnvHook?.(input, output)
    await bashFileReadGuardHook?.(input, output)
    await oracleMdOnlyHook?.(input, output)
    await mouseNotepadHook?.(input, output)
    await niobeHookHook?.(input, output)
    if (input.tool === "subagent") {
      // Subagent policy (Wave-3 mutator): skill prepend -> complexity rewrite -> enforcement.
      // Runs BEFORE softwareDevEnforcementHook so enforcement's prepended
      // <system-reminder> stays outermost (last prepend wins outermost).
      applySubagentPolicy(input, output, subagentPolicy)
    }
    await softwareDevEnforcementHook?.(input, output) // software-dev-enforcement: native subagent guard (append-only, Wave-3 outermost)

    const wave3Message = typeof output.message === "string" ? output.message : undefined
    if (preexistingMessage && preexistingMessage !== wave3Message && !wave3Message?.startsWith(preexistingMessage)) {
      output.message = [preexistingMessage, wave3Message].filter(Boolean).join("\n\n")
    }

    if (input.tool === "slashcommand") {
      const rawCommand = typeof output.args.command === "string" ? output.args.command : undefined
      const command = rawCommand?.replace(LEADING_SLASH_RE, "").toLowerCase()
      const sessionID = input.sessionID || getMainSessionID()

      if (hooks.matrixLoop) {
        if (command === "matrix-loop" && sessionID) {
          const rawArgs = rawCommand?.replace(LOOP_COMMAND_RE, "") || ""
          const taskMatch = rawArgs.match(QUOTED_STRING_RE)
          const prompt =
            taskMatch?.[1] ||
            rawArgs.split(FLAG_SPLIT_RE)[0]?.trim() ||
            "Complete the task as instructed"

          const maxIterMatch = rawArgs.match(MAX_ITERATIONS_RE)
          const promiseMatch = rawArgs.match(COMPLETION_PROMISE_RE)

          hooks.matrixLoop.startLoop(sessionID, prompt, {
            maxIterations: maxIterMatch ? parseInt(maxIterMatch[1], 10) : undefined,
            completionPromise: promiseMatch?.[1],
          })
        } else if (command === "cancel-loop" && sessionID) {
          hooks.matrixLoop.cancelLoop(sessionID)
        } else if (command === "rp-loop" && sessionID) {
          const rawArgs = rawCommand?.replace(LOOP_COMMAND_RE, "") || ""
          const taskMatch = rawArgs.match(QUOTED_STRING_RE)
          const prompt =
            taskMatch?.[1] ||
            rawArgs.split(FLAG_SPLIT_RE)[0]?.trim() ||
            "Complete the task as instructed"

          const maxIterMatch = rawArgs.match(MAX_ITERATIONS_RE)
          const promiseMatch = rawArgs.match(COMPLETION_PROMISE_RE)

          hooks.matrixLoop.startLoop(sessionID, prompt, {
            redpill: true,
            maxIterations: maxIterMatch ? parseInt(maxIterMatch[1], 10) : undefined,
            completionPromise: promiseMatch?.[1],
          })
        }
      }

      if (command === "stop-continuation" && sessionID) {
        await hooks.stopContinuationGuard?.stop(sessionID)
        hooks.matrixLoop?.cancelLoop(sessionID)
        clearMissionState(ctx.directory)
        log("[stop-continuation] All continuation mechanisms stopped", {
          sessionID,
        })
      }

      if (command === "assembly" && sessionID) {
        const subcommand = rawCommand?.replace(/^\/?assembly\s*/i, "").trim().toLowerCase()
        let notice: string
        if (subcommand === "disable" || subcommand === "off") {
          disableAssembly(sessionID)
          notice = "Assembly disabled for this session. Run `/assembly enable` to re-enable it."
        } else if (subcommand === "enable" || subcommand === "on") {
          enableAssembly(sessionID)
          notice = "Assembly enabled for this session."
        } else {
          const state = isAssemblyDisabled(sessionID) ? "disabled" : "enabled"
          log("[assembly] Assembly state check", { sessionID, state })
          notice = `Assembly is ${state} for this session.`
        }
        const existing = typeof output.message === "string" && output.message.length > 0 ? output.message : undefined
        output.message = existing ? `${existing}\n\n${notice}` : notice
      }

      if (command === "redpill" && sessionID) {
        const subcommand = rawCommand?.replace(/^\/?redpill\s*/i, "").trim().toLowerCase()
        if (subcommand === "disable" || subcommand === "off") {
          disableRedpill(sessionID)
        } else if (subcommand === "enable" || subcommand === "on") {
          enableRedpill(sessionID)
        } else {
          const state = getRedpillState(sessionID) ?? "default (keyword-triggered)"
          log("[redpill] Redpill state check", { sessionID, state })
        }
      }

      if (command === "end-redpill" && sessionID) {
        disableRedpill(sessionID)
        log("[end-redpill] Redpill disabled via /end-redpill", { sessionID })
      }
    }
  }
}
