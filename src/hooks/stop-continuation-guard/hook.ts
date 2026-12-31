import {
  clearMissionStop,
  clearMissionStopRequest,
  readMissionState,
  requestMissionStop,
  updateMissionState,
} from "../../features/mission-state"
import type { V2Event } from "../../plugin/tool/context"
import { log } from "../../shared/runtime/logger"
import { hasPendingQuestionMessage } from "../../shared/session/awaiting-user"
import type { NativePluginContext } from "../../shared/session/session-context-source"
import { fetchSessionMessages } from "../../shared/session/session-context-source"
import { stateRootFromPluginContext } from "../../shared/session/state-root"
import { stopWithDeadline } from "./stop-deadline"

const HOOK_NAME = "stop-continuation-guard"

export const STALE_STOP_MS = 30_000

function getMonotonicNow(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now()
  }
  return Date.now()
}

interface StopContinuationGuardOptions {
  directory?: string
  backgroundManager?: {
    cancelAllForSession: (sessionID: string) => number
  }
  isAwaitingUser?: (sessionID: string) => boolean
  pendingIdsForSession?: (sessionID: string) => string[]
  disarmTask?: (taskId: string) => void
  disarmAllTasks?: () => void
  stopDeadlineMs?: number
  isBusy?: (sessionID: string) => boolean
  nowMonotonic?: () => number
}

export interface StopBlockVerdict {
  blocked: boolean
  reason: string
  continuationHint?: string
}

export interface StopContinuationGuard {
  event: (event: V2Event) => Promise<void>
  "chat.message": (input: { sessionID?: string }) => Promise<void>
  stop: (sessionID: string) => Promise<void>
  stopBounded: (sessionID: string) => Promise<{ forced: boolean; abandoned: string[] }>
  isStopped: (sessionID: string) => boolean
  shouldBlock: (sessionID: string) => StopBlockVerdict
  clear: (sessionID: string) => void
}

export function createStopContinuationGuardHook(
  ctx: NativePluginContext,
  options?: StopContinuationGuardOptions,
): StopContinuationGuard {
  const stateRoot = options?.directory ?? stateRootFromPluginContext(ctx)
  const nowMonotonic = options?.nowMonotonic ?? getMonotonicNow
  const lastStopBySession = new Map<string, number>()

  const requestStopOnMission = (sessionID: string): void => {
    const next = updateMissionState(stateRoot, requestMissionStop)
    if (next) {
      lastStopBySession.set(sessionID, nowMonotonic())
      log(`[${HOOK_NAME}] Continuation stopped for session`, { sessionID })
    } else {
      log(`[${HOOK_NAME}] No active mission to stop`, { sessionID })
    }
  }

  const clearStopOnMission = (reason: string, sessionID?: string): void => {
    const cleared = updateMissionState(stateRoot, clearMissionStop)
    if (sessionID === undefined) {
      lastStopBySession.clear()
    } else {
      lastStopBySession.delete(sessionID)
    }
    if (cleared) {
      log(`[${HOOK_NAME}] Continuation guard cleared (${reason})`, { sessionID })
    }
  }

  const isSessionAwaitingUser = async (sessionID: string): Promise<boolean> => {
    if (options?.isAwaitingUser?.(sessionID)) return true
    try {
      return hasPendingQuestionMessage(await fetchSessionMessages(ctx, sessionID))
    } catch (error) {
      log(`[${HOOK_NAME}] Messages fetch failed, assuming not awaiting user`, { sessionID, error: String(error) })
      return false
    }
  }

  const stop = async (sessionID: string): Promise<void> => {
    requestStopOnMission(sessionID)

    if (!options?.backgroundManager) return

    if (await isSessionAwaitingUser(sessionID)) {
      log(`[${HOOK_NAME}] Background cancellation suppressed: awaiting user`, { sessionID })
      return
    }

    const cancelled = options.backgroundManager.cancelAllForSession(sessionID)
    if (cancelled > 0) {
      log(`[${HOOK_NAME}] Cancelled ${cancelled} background task(s) for session`, { sessionID })
    }
  }

  const stopBounded = async (
    sessionID: string,
  ): Promise<{ forced: boolean; abandoned: string[] }> => {
    requestStopOnMission(sessionID)
    if (await isSessionAwaitingUser(sessionID)) {
      log(`[${HOOK_NAME}] Background cancellation suppressed: awaiting user`, { sessionID })
      return { forced: false, abandoned: [] }
    }
    return stopWithDeadline(
      sessionID,
      {
        cancel: () => {
          const before = options?.pendingIdsForSession?.(sessionID) ?? []
          options?.backgroundManager?.cancelAllForSession(sessionID)
          return before
        },
        pendingIds: () => options?.pendingIdsForSession?.(sessionID) ?? [],
        disarm: (taskId: string) => options?.disarmTask?.(taskId),
        disarmAll: () => options?.disarmAllTasks?.(),
      },
      { deadlineMs: options?.stopDeadlineMs },
    )
  }

  const shouldBlock = (sessionID: string): StopBlockVerdict => {
    const mission = readMissionState(stateRoot)
    if (!mission?.stop_requested) {
      return { blocked: false, reason: "not-stopped" }
    }
    const lastStopMonotonic = lastStopBySession.get(sessionID)
    const ageMs =
      lastStopMonotonic !== undefined
        ? nowMonotonic() - lastStopMonotonic
        : Date.now() - Date.parse(mission.updated_at)
    if (!Number.isFinite(ageMs) || ageMs > STALE_STOP_MS) {
      clearStopOnMission("stale-enforcer-state", sessionID)
      return { blocked: false, reason: "stale-enforcer-state" }
    }
    const busy = options?.isBusy?.(sessionID) ?? true
    if (!busy) {
      clearStopOnMission("idle-authoritative", sessionID)
      return { blocked: false, reason: "idle-authoritative" }
    }
    return {
      blocked: true,
      reason: "continuation-stopped: session busy",
      continuationHint:
        "Continuation is stopped for this session. Send a new message to clear the stop flag, or re-issue stop-continuation once in-flight tasks settle.",
    }
  }

  const isStopped = (sessionID: string): boolean => {
    return shouldBlock(sessionID).blocked
  }

  const clear = (sessionID: string): void => {
    clearMissionStopRequest(stateRoot)
    lastStopBySession.delete(sessionID)
    log(`[${HOOK_NAME}] Continuation guard cleared for session`, { sessionID })
  }

  const eventHandler = async (event: V2Event): Promise<void> => {
    const props = event.data as Record<string, unknown> | undefined

    if (event.type === "session.deleted") {
      const sessionInfo = props?.info as { id?: string } | undefined
      if (sessionInfo?.id) {
        clear(sessionInfo.id)
        log(`[${HOOK_NAME}] Session deleted: cleaned up`, { sessionID: sessionInfo.id })
      }
    }
  }

  const chatMessage = async ({
    sessionID,
  }: {
    sessionID?: string
  }): Promise<void> => {
    if (!sessionID) return
    const mission = readMissionState(stateRoot)
    if (mission?.stop_requested) {
      clearMissionStopRequest(stateRoot)
      lastStopBySession.delete(sessionID)
      log(`[${HOOK_NAME}] Cleared stop state on new user message`, { sessionID })
    }
  }

  return {
    event: eventHandler,
    "chat.message": chatMessage,
    stop,
    stopBounded,
    isStopped,
    shouldBlock,
    clear,
  }
}
