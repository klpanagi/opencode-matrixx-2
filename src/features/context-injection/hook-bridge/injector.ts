import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { isSqliteBackend } from "../../../shared/config/opencode-storage-detection"
import { log } from "../../../shared/runtime/logger"
import type { SessionContextCarrier } from "../../../shared/session/session-context-source"
import { fetchSessionMessages } from "../../../shared/session/session-context-source"
import type { SessionMessage } from "../../../shared/session/session-message"
import { MESSAGE_STORAGE, PART_STORAGE } from "./constants"
import { getCachedSdkMessages, setCachedSdkMessages } from "./sdk-message-cache"
import type { MessageMeta, OriginalMessageContext, TextPart, ToolPermission } from "./types"

export interface StoredMessage {
  agent?: string
  model?: { providerID?: string; modelID?: string; variant?: string }
  tools?: Record<string, ToolPermission>
}

export type MessageSource = SessionContextCarrier

interface LegacyMessageInfo {
  agent?: string
  model?: {
    providerID?: string
    modelID?: string
    variant?: string
  }
  providerID?: string
  modelID?: string
  tools?: Record<string, ToolPermission>
}

type SDKMessage = SessionMessage & { info?: LegacyMessageInfo }

function asSessionCarrier(source: MessageSource): SessionContextCarrier | undefined {
  if (typeof source !== "object" || source === null) return undefined
  const session = (source as { session?: unknown }).session
  if (typeof session !== "object" || session === null) return undefined
  if (typeof (session as { context?: unknown }).context !== "function") return undefined
  return { session: session as SessionContextCarrier["session"] }
}

function convertSDKMessageToStoredMessage(msg: SDKMessage): StoredMessage | null {
  const info = msg.info

  const agent = msg.agent ?? info?.agent
  const providerID = msg.model?.providerID ?? info?.model?.providerID ?? info?.providerID
  const modelID = msg.model?.modelID ?? info?.model?.modelID ?? info?.modelID
  const variant = msg.model?.variant ?? info?.model?.variant

  if (!agent && !providerID && !modelID) {
    return null
  }

  return {
    agent,
    model: providerID && modelID
      ? { providerID, modelID, ...(variant ? { variant } : {}) }
      : undefined,
    tools: info?.tools,
  }
}

// TODO: These SDK-based functions are exported for future use when hooks migrate to async.
// Currently, callers still use the sync JSON-based functions which return null on beta.
// Migration requires making callers async, which is a larger refactoring.
// See: https://github.com/klpanagi/opencode-matrixx/pull/1837

/**
 * Finds the nearest message with required fields using the native session
 * context (for beta/SQLite backend).
 * Uses fetchSessionMessages() to fetch message data from SQLite.
 */
/**
 * Single choke point for native session message reads in this feature.
 * Returns an array SHARED with the cache — callers must not mutate it.
 */
async function fetchSdkMessages(
  client: MessageSource,
  sessionID: string,
  timeoutMs: number
): Promise<SDKMessage[] | null> {
  const cached = getCachedSdkMessages(sessionID)
  if (cached) {
    return cached as SDKMessage[]
  }

  const carrier = asSessionCarrier(client)
  if (!carrier) {
    log("[hook-message-injector] SDK message fetch skipped: no native session context available", {
      sessionID,
    })
    return null
  }

  try {
    const response = await Promise.race([
      fetchSessionMessages(carrier, sessionID),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`SDK messages timeout after ${timeoutMs}ms`)), timeoutMs)
      ),
    ])
    setCachedSdkMessages(sessionID, response)
    const messages = response as SDKMessage[]
    return messages
  } catch (error) {
    log("[hook-message-injector] SDK message fetch failed", {
      sessionID,
      error: String(error),
    })
    return null
  }
}

export async function findNearestMessageWithFieldsFromSDK(
  client: MessageSource,
  sessionID: string,
  timeoutMs = 5000
): Promise<StoredMessage | null> {
  const messages = await fetchSdkMessages(client, sessionID, timeoutMs)
  if (!messages) return null

  try {
    for (let i = messages.length - 1; i >= 0; i--) {
      const stored = convertSDKMessageToStoredMessage(messages[i])
      if (stored?.agent && stored.model?.providerID && stored.model?.modelID) {
        return stored
      }
    }

    for (let i = messages.length - 1; i >= 0; i--) {
      const stored = convertSDKMessageToStoredMessage(messages[i])
      if (stored?.agent || (stored?.model?.providerID && stored?.model?.modelID)) {
        return stored
      }
    }
  } catch (error) {
    log("[hook-message-injector] SDK message fetch failed", {
      sessionID,
      error: String(error),
    })
  }
  return null
}

/**
 * Finds the FIRST (oldest) message with agent field using SDK (for beta/SQLite backend).
 */
export async function findFirstMessageWithAgentFromSDK(
  client: MessageSource,
  sessionID: string,
  timeoutMs = 5000
): Promise<string | null> {
  const messages = await fetchSdkMessages(client, sessionID, timeoutMs)
  if (!messages) return null

  try {
    for (const msg of messages) {
      const stored = convertSDKMessageToStoredMessage(msg)
      if (stored?.agent) {
        return stored.agent
      }
    }
  } catch (error) {
    log("[hook-message-injector] SDK agent scan failed", {
      sessionID,
      error: String(error),
    })
  }
  return null
}

/**
 * Finds the nearest message with required fields (agent, model.providerID, model.modelID).
 * Reads from JSON files - for stable (JSON) backend.
 *
 * **Version-gated behavior:**
 * - On beta (SQLite backend): Returns null immediately (no JSON storage)
 * - On stable (JSON backend): Reads from JSON files in messageDir
 *
 * @deprecated Use findNearestMessageWithFieldsFromSDK for beta/SQLite backend
 */
export function findNearestMessageWithFields(messageDir: string): StoredMessage | null {
  // On beta SQLite backend, skip JSON file reads entirely
  if (isSqliteBackend()) {
    return null
  }

  try {
    const files = readdirSync(messageDir)
      .filter((f) => f.endsWith(".json"))
      .sort()
      .reverse()

    let firstPartial: StoredMessage | null = null
    for (const file of files) {
      try {
        const content = readFileSync(join(messageDir, file), "utf-8")
        const msg = JSON.parse(content) as StoredMessage
        if (msg.agent && msg.model?.providerID && msg.model?.modelID) {
          return msg
        }
        if (
          firstPartial === null &&
          (msg.agent || (msg.model?.providerID && msg.model?.modelID))
        ) {
          firstPartial = msg
        }
      } catch {
      }
    }
    return firstPartial
  } catch {
    return null
  }
}

/**
 * Finds the FIRST (oldest) message in the session with agent field.
 * Reads from JSON files - for stable (JSON) backend.
 *
 * **Version-gated behavior:**
 * - On beta (SQLite backend): Returns null immediately (no JSON storage)
 * - On stable (JSON backend): Reads from JSON files in messageDir
 *
 * @deprecated Use findFirstMessageWithAgentFromSDK for beta/SQLite backend
 */
export function findFirstMessageWithAgent(messageDir: string): string | null {
  // On beta SQLite backend, skip JSON file reads entirely
  if (isSqliteBackend()) {
    return null
  }

  try {
    const files = readdirSync(messageDir)
      .filter((f) => f.endsWith(".json"))
      .sort()

    for (const file of files) {
      try {
        const content = readFileSync(join(messageDir, file), "utf-8")
        const msg = JSON.parse(content) as StoredMessage
        if (msg.agent) {
          return msg.agent
        }
      } catch {
      }
    }
  } catch {
    return null
  }
  return null
}

function readJsonMessageContext(messageDir: string): {
  prevMessage: StoredMessage | null
  firstMessageAgent: string | null
} {
  try {
    const files = readdirSync(messageDir)
      .filter((f) => f.endsWith(".json"))
      .sort()

    let firstMessageAgent: string | null = null
    let nearestFull: StoredMessage | null = null
    let nearestPartial: StoredMessage | null = null

    for (const file of files) {
      try {
        const content = readFileSync(join(messageDir, file), "utf-8")
        const msg = JSON.parse(content) as StoredMessage
        if (firstMessageAgent === null && msg.agent) {
          firstMessageAgent = msg.agent
        }
        if (msg.agent && msg.model?.providerID && msg.model?.modelID) {
          nearestFull = msg
        } else if (msg.agent || (msg.model?.providerID && msg.model?.modelID)) {
          nearestPartial = msg
        }
      } catch {
      }
    }

    return {
      prevMessage: nearestFull ?? nearestPartial,
      firstMessageAgent,
    }
  } catch {
    return { prevMessage: null, firstMessageAgent: null }
  }
}

function generateMessageId(): string {
  const timestamp = Date.now().toString(16)
  const random = Math.random().toString(36).substring(2, 14)
  return `msg_${timestamp}${random}`
}

function generatePartId(): string {
  const timestamp = Date.now().toString(16)
  const random = Math.random().toString(36).substring(2, 10)
  return `prt_${timestamp}${random}`
}

function getOrCreateMessageDir(sessionID: string): string {
  if (!existsSync(MESSAGE_STORAGE)) {
    mkdirSync(MESSAGE_STORAGE, { recursive: true })
  }

  const directPath = join(MESSAGE_STORAGE, sessionID)
  if (existsSync(directPath)) {
    return directPath
  }

  for (const dir of readdirSync(MESSAGE_STORAGE)) {
    const sessionPath = join(MESSAGE_STORAGE, dir, sessionID)
    if (existsSync(sessionPath)) {
      return sessionPath
    }
  }

  mkdirSync(directPath, { recursive: true })
  return directPath
}

/**
 * Injects a hook message into the session storage.
 *
 * **Version-gated behavior:**
 * - On beta (SQLite backend): Logs warning and skips injection (writes are invisible to SQLite)
 * - On stable (JSON backend): Writes message and part JSON files
 *
 * Features degraded on beta:
 * - Hook message injection (e.g., continuation prompts, context injection) won't persist
 * - Niobe hook's injected messages won't be visible in SQLite backend
 * - Todo continuation enforcer's injected prompts won't persist
 * - Ralph loop's continuation prompts won't persist
 *
 * @param sessionID - Target session ID
 * @param hookContent - Content to inject
 * @param originalMessage - Context from the original message
 * @returns true if injection succeeded, false otherwise
 */
export async function injectHookMessage(
  sessionID: string,
  hookContent: string,
  originalMessage: OriginalMessageContext
): Promise<boolean> {
  if (!hookContent || hookContent.trim().length === 0) {
    log("[hook-message-injector] Attempted to inject empty hook content, skipping injection", {
      sessionID,
      hasAgent: !!originalMessage.agent,
      hasModel: !!(originalMessage.model?.providerID && originalMessage.model?.modelID)
    })
    return false
  }

  if (isSqliteBackend()) {
    log("[hook-message-injector] Skipping JSON message injection on SQLite backend. " +
        "In-flight injection is handled via experimental.chat.messages.transform hook. " +
        "JSON write path is not needed when SQLite is the storage backend.", {
      sessionID,
      agent: originalMessage.agent,
    })
    return false
  }

  const messageDir = getOrCreateMessageDir(sessionID)

  const needsFallback =
    !originalMessage.agent ||
    !originalMessage.model?.providerID ||
    !originalMessage.model?.modelID

  const fallback = needsFallback ? findNearestMessageWithFields(messageDir) : null

  const now = Date.now()
  const messageID = generateMessageId()
  const partID = generatePartId()

  const rawAgent = originalMessage.agent ?? fallback?.agent
  const resolvedAgent = rawAgent && rawAgent.toLowerCase() !== "general" ? rawAgent : undefined
  const resolvedModel =
    originalMessage.model?.providerID && originalMessage.model?.modelID
      ? { 
          providerID: originalMessage.model.providerID, 
          modelID: originalMessage.model.modelID,
          ...(originalMessage.model.variant ? { variant: originalMessage.model.variant } : {})
        }
      : fallback?.model?.providerID && fallback?.model?.modelID
        ? { 
            providerID: fallback.model.providerID, 
            modelID: fallback.model.modelID,
            ...(fallback.model.variant ? { variant: fallback.model.variant } : {})
          }
        : undefined
  const resolvedTools = originalMessage.tools ?? fallback?.tools

  const messageMeta: MessageMeta = {
    id: messageID,
    sessionID,
    role: "user",
    time: {
      created: now,
    },
    ...(resolvedAgent !== undefined ? { agent: resolvedAgent } : {}),
    model: resolvedModel,
    path:
      originalMessage.path?.cwd
        ? {
            cwd: originalMessage.path.cwd,
            root: originalMessage.path.root ?? "/",
          }
        : undefined,
    tools: resolvedTools,
  }

  const textPart: TextPart = {
    id: partID,
    type: "text",
    text: hookContent,
    synthetic: true,
    time: {
      start: now,
      end: now,
    },
    messageID,
    sessionID,
  }

  try {
    // Compact async JSON writes: drop 2-space indentation (~1.3x fewer bytes
    // on message/part metadata) and keep the event loop free. See PR #1837
    // (migrate hooks off sync JSON I/O).
    await writeFile(join(messageDir, `${messageID}.json`), JSON.stringify(messageMeta))

    const partDir = join(PART_STORAGE, messageID)
    if (!existsSync(partDir)) {
      mkdirSync(partDir, { recursive: true })
    }
    await writeFile(join(partDir, `${partID}.json`), JSON.stringify(textPart))

    return true
  } catch {
    return false
  }
}

export async function resolveMessageContext(
  sessionID: string,
  client: MessageSource,
  messageDir: string | null
): Promise<{ prevMessage: StoredMessage | null; firstMessageAgent: string | null }> {
  if (isSqliteBackend()) {
    const [prevMessage, firstMessageAgent] = await Promise.all([
      findNearestMessageWithFieldsFromSDK(client, sessionID),
      findFirstMessageWithAgentFromSDK(client, sessionID),
    ])
    return { prevMessage, firstMessageAgent }
  }

  if (!messageDir) {
    return { prevMessage: null, firstMessageAgent: null }
  }

  return readJsonMessageContext(messageDir)
}
