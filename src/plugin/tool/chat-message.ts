import type { MatrixxConfig } from "../../config"
import { clearMissionStopRequest } from "../../features/mission-state"
import {
  setSessionAgent,
  setSessionModel,
} from "../../features/session-state/state"
import { hasConnectedProvidersCache } from "../../shared"
import {
  applyAgentVariant,
  resolveAgentVariant,
  resolveVariantForModel,
} from "../../shared/agent/agent-variant"
import { log } from "../../shared/runtime/logger"
import { notify } from "../../shared/runtime/notify"
import { stateRootFromPluginContext } from "../../shared/session/state-root"
import type { DomainHooks } from "../setup-domains"
import type { MatrixxContext } from "./context"

type FirstMessageVariantGate = {
  shouldOverride: (sessionID: string) => boolean
  markApplied: (sessionID: string) => void
}

type ChatMessageInput = {
  sessionID: string
  agent?: string
  model?: { providerID: string; modelID: string }
}
type ChatMessagePart = { type: string; text?: string; [key: string]: unknown }
type ChatMessageHandlerOutput = { message: Record<string, unknown>; parts: ChatMessagePart[] }
type StartWorkHookOutput = { parts: Array<{ type: string; text?: string }> }

function isStartWorkHookOutput(value: unknown): value is StartWorkHookOutput {
  if (typeof value !== "object" || value === null) return false
  const record = value as Record<string, unknown>
  const partsValue = record.parts
  if (!Array.isArray(partsValue)) return false
  return partsValue.every((part) => {
    if (typeof part !== "object" || part === null) return false
    const partRecord = part as Record<string, unknown>
    return typeof partRecord.type === "string"
  })
}

const OBSERVER_NAMES = ["stopContinuationGuard", "runtimeFallback"] as const

export function createChatMessageHandler(args: {
  ctx: MatrixxContext
  pluginConfig: MatrixxConfig
  firstMessageVariantGate: FirstMessageVariantGate
  hooks: DomainHooks
}): (input: ChatMessageInput, output: ChatMessageHandlerOutput) => Promise<void> {
  const { ctx, pluginConfig, firstMessageVariantGate, hooks } = args
  const stateRoot =
    typeof ctx.directory === "string" ? stateRootFromPluginContext(ctx) : undefined

  const inputSecretGuardHook = hooks.inputSecretGuard?.["chat.message"]
  const stopContinuationGuardHook = hooks.stopContinuationGuard?.["chat.message"]
  const keywordDetectorHook = hooks.keywordDetector?.["chat.message"]
  const autoSlashCommandHook = hooks.autoSlashCommand?.["chat.message"]
  const startWorkHook = hooks.startWork?.["chat.message"]
  const designIntentPreserverHook = hooks.designIntentPreserver?.["chat.message"]
  const runtimeFallbackHook = hooks.runtimeFallback?.["chat.message"]

  let connectedProvidersProbeRan = false

  return async (input: ChatMessageInput, output: ChatMessageHandlerOutput): Promise<void> => {
    if (input.agent) {
      setSessionAgent(input.sessionID, input.agent)
    }

    if (input.model) {
      setSessionModel(input.sessionID, `${input.model.providerID}/${input.model.modelID}`)
    }

    const message = output.message

    if (firstMessageVariantGate.shouldOverride(input.sessionID)) {
      if (message.variant === undefined) {
        const variant =
          input.model && input.agent
            ? resolveVariantForModel(pluginConfig, input.agent, input.model)
            : resolveAgentVariant(pluginConfig, input.agent)
        if (variant !== undefined) {
          message.variant = variant
        }
      }
      firstMessageVariantGate.markApplied(input.sessionID)
    } else {
      if (input.model && input.agent && message.variant === undefined) {
        const variant = resolveVariantForModel(pluginConfig, input.agent, input.model)
        if (variant !== undefined) {
          message.variant = variant
        }
      } else {
        applyAgentVariant(pluginConfig, input.agent, message)
      }
    }

    const observers = Promise.allSettled([
      stopContinuationGuardHook?.(input),
      runtimeFallbackHook?.(input, output),
    ])

    try {
      if (inputSecretGuardHook) await inputSecretGuardHook(input, output)
      if (keywordDetectorHook) await keywordDetectorHook(input, output)
      if (autoSlashCommandHook) await autoSlashCommandHook(input, output)
      if (startWorkHook && isStartWorkHookOutput(output)) {
        await startWorkHook(input, output)
      }
      if (designIntentPreserverHook) await designIntentPreserverHook(input, output)
    } finally {
      const outcomes = await observers
      for (let index = 0; index < outcomes.length; index++) {
        const outcome = outcomes[index]
        if (outcome.status === "rejected") {
          log("[chat.message] read-only observer failed; continuing", {
            hook: OBSERVER_NAMES[index],
            sessionID: input.sessionID,
            error:
              outcome.reason instanceof Error
                ? outcome.reason.message
                : String(outcome.reason),
          })
        }
      }
    }

    if (stateRoot) {
      clearMissionStopRequest(stateRoot)
    }

    if (!connectedProvidersProbeRan) {
      connectedProvidersProbeRan = true
      if (!hasConnectedProvidersCache()) {
        notify("warn", "Provider Cache Missing: Model filtering disabled. RESTART OpenCode to enable full functionality.")
      }
    }
  }
}
