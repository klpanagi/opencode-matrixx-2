import { afterEach, describe, expect, spyOn, test } from "bun:test"
import * as fs from "node:fs"

import type { MatrixxConfig } from "../../../src/config"
import type { DomainHooks } from "../../../src/plugin/setup-domains"
import { createChatMessageHandler } from "../../../src/plugin/tool/chat-message"
import type { MatrixxContext } from "../../../src/plugin/tool/context"
import {
  type NotifyLevel,
  resetNotifySink,
  setNotifySink,
} from "../../../src/shared/runtime/notify"

const MISSING_CACHE_WARNING =
  "Provider Cache Missing: Model filtering disabled. RESTART OpenCode to enable full functionality."

type Warning = { level: NotifyLevel; message: string }

interface FsProbe {
  existsSyncCalls(): number
  readFileSyncCalls(): number
}

function createHandler() {
  return createChatMessageHandler({
    ctx: {} as unknown as MatrixxContext,
    pluginConfig: {} as MatrixxConfig,
    firstMessageVariantGate: { shouldOverride: () => false, markApplied: () => {} },
    hooks: {} as unknown as DomainHooks,
  })
}

async function sendMessages(
  handler: ReturnType<typeof createHandler>,
  count: number,
): Promise<void> {
  const input = { sessionID: "ses_cache_probe" }
  for (let index = 0; index < count; index++) {
    await handler(input, { message: {}, parts: [{ type: "text", text: "hello" }] })
  }
}

describe("createChatMessageHandler - connected-providers cache probe gate", () => {
  const restores: Array<() => void> = []
  const warnings: Warning[] = []

  afterEach(() => {
    resetNotifySink()
    for (const restore of restores.splice(0)) restore()
  })

  function probeFs(options: { exists: boolean }): FsProbe {
    let existsSyncCalls = 0
    let readFileSyncCalls = 0
    const existsSpy = spyOn(fs, "existsSync").mockImplementation((() => {
      existsSyncCalls++
      return options.exists
    }) as typeof fs.existsSync)
    const readSpy = spyOn(fs, "readFileSync").mockImplementation((() => {
      readFileSyncCalls++
      return ""
    }) as typeof fs.readFileSync)
    restores.push(() => existsSpy.mockRestore())
    restores.push(() => readSpy.mockRestore())
    return {
      existsSyncCalls: () => existsSyncCalls,
      readFileSyncCalls: () => readFileSyncCalls,
    }
  }

  function captureWarnings(): void {
    warnings.length = 0
    setNotifySink((level, message) => {
      warnings.push({ level, message })
    })
  }

  test("#given cache present #when handler processes 3 messages #then existsSync runs once and readFileSync never", async () => {
    //#given a handler and a present cache file
    const probe = probeFs({ exists: true })
    captureWarnings()
    const handler = createHandler()

    //#when one handler processes three messages
    await sendMessages(handler, 3)

    //#then the probe is gated per handler, not per message, and reads no file
    expect(probe.existsSyncCalls()).toBe(1)
    expect(probe.readFileSyncCalls()).toBe(0)
  })

  test("#given cache present #when handler processes messages #then zero warnings are emitted", async () => {
    //#given a present cache and a warning sink
    probeFs({ exists: true })
    captureWarnings()
    const handler = createHandler()

    //#when one handler processes three messages
    await sendMessages(handler, 3)

    //#then no missing-cache warning is emitted
    expect(warnings).toHaveLength(0)
  })

  test("#given cache missing #when handler processes 3 messages #then warning emitted once with unchanged text", async () => {
    //#given a missing cache and a warning sink
    const probe = probeFs({ exists: false })
    captureWarnings()
    const handler = createHandler()

    //#when one handler processes three messages
    await sendMessages(handler, 3)

    //#then one probe and one warn notification with the existing message
    expect(probe.existsSyncCalls()).toBe(1)
    expect(probe.readFileSyncCalls()).toBe(0)
    expect(warnings).toEqual([{ level: "warn", message: MISSING_CACHE_WARNING }])
  })

  test("#given a new handler #when it processes messages #then it probes again with a fresh closure", async () => {
    //#given a first handler that has already probed
    const probe = probeFs({ exists: true })
    captureWarnings()
    const firstHandler = createHandler()
    await sendMessages(firstHandler, 2)
    expect(probe.existsSyncCalls()).toBe(1)

    //#when a fresh handler processes messages
    const secondHandler = createHandler()
    await sendMessages(secondHandler, 2)

    //#then the new handler probed once more
    expect(probe.existsSyncCalls()).toBe(2)
  })
})
