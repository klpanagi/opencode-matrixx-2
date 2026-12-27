import type { V2Event } from "../../plugin/tool/context"
import type { NativePluginContext } from "../../shared/session/session-context-source"
import { stateRootFromPluginContext } from "../../shared/session/state-root"
import { getTranscriptPath as getDefaultTranscriptPath } from "../../shared/session/transcript-path"
import { DEFAULT_COMPLETION_TAIL_BYTES } from "./completion-promise-detector"
import { createLoopSessionRecovery } from "./loop-session-recovery"
import { createLoopStateController } from "./loop-state-controller"
import { createMatrixLoopEventHandler } from "./matrix-loop-event-handler"
import type { MatrixLoopOptions, MatrixLoopState } from "./types"

export interface MatrixLoopHook {
  event: (event: V2Event) => Promise<void>
  startLoop: (
    sessionID: string,
    prompt: string,
    options?: { maxIterations?: number; completionPromise?: string; redpill?: boolean },
  ) => boolean
  cancelLoop: (sessionID: string) => boolean
  getState: () => MatrixLoopState | null
}

const DEFAULT_API_TIMEOUT = 5000 as const

function resolveCompletionTailBytes(config: MatrixLoopOptions["config"]): number {
  const raw = process.env.MATRIXX_COMPLETION_TAIL_BYTES?.trim()
  if (raw) {
    const parsed = Number(raw)
    if (Number.isInteger(parsed) && parsed >= 0) return parsed
  }
  return config?.completion_tail_bytes ?? DEFAULT_COMPLETION_TAIL_BYTES
}

export function createMatrixLoopHook(
  ctx: NativePluginContext,
  options?: MatrixLoopOptions,
): MatrixLoopHook {
  const config = options?.config
  const stateRoot = stateRootFromPluginContext(ctx)
  const getTranscriptPath = options?.getTranscriptPath ?? getDefaultTranscriptPath
  const apiTimeout = options?.apiTimeout ?? DEFAULT_API_TIMEOUT
  const checkSessionExists = options?.checkSessionExists
  const completionTailBytes = resolveCompletionTailBytes(config)

  const loopState = createLoopStateController({
    directory: stateRoot,
    config,
  })
  const sessionRecovery = createLoopSessionRecovery()

  const event = createMatrixLoopEventHandler(ctx, {
    directory: stateRoot,
    apiTimeoutMs: apiTimeout,
    completionTailBytes,
    getTranscriptPath,
    checkSessionExists,
    sessionRecovery,
    loopState,
    verification: options?.verification,
  })

  return {
    event,
    startLoop: loopState.startLoop,
    cancelLoop: loopState.cancelLoop,
    getState: loopState.getState as () => MatrixLoopState | null,
  }
}
