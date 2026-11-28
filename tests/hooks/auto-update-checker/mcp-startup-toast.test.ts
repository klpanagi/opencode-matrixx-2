/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test"
import { showMcpStartupNoticeIfAny } from "../../../src/hooks/auto-update-checker/hook/mcp-startup-toast"
import { _resetMcpStartupFailuresForTesting, setMcpStartupFailures } from "../../../src/mcps/mcp-startup-state"
import { resetNotifySink, setNotifySink } from "../../../src/shared/runtime/notify"

afterEach(() => {
  _resetMcpStartupFailuresForTesting()
  resetNotifySink()
})

describe("showMcpStartupNoticeIfAny", () => {
  test("silent when no startup failures (healthy)", async () => {
    //#given
    _resetMcpStartupFailuresForTesting()
    const seen: Array<{ level: string; message: string }> = []
    setNotifySink((level, message) => {
      seen.push({ level, message: String(message) })
    })

    //#when
    await showMcpStartupNoticeIfAny()

    //#then
    expect(seen).toEqual([])
  })

  test("warns with the failing MCP name and its error", async () => {
    //#given
    setMcpStartupFailures([
      {
        name: "context7",
        error: "remote endpoint unreachable; set CONTEXT7_API_KEY or check the network",
      },
    ])
    const seen: Array<{ level: string; message: string }> = []
    setNotifySink((level, message) => {
      seen.push({ level, message: String(message) })
    })

    //#when
    await showMcpStartupNoticeIfAny()

    //#then
    expect(seen).toHaveLength(1)
    expect(seen[0]?.level).toBe("warn")
    const text = seen[0]?.message ?? ""
    expect(text).toContain("[mcp-startup] context7 MCP is disabled:")
    expect(text).toContain("CONTEXT7_API_KEY")
    expect(text).not.toContain("document_reader")
    expect(text).not.toContain("available for use")
    expect(text).not.toContain("ready to use")
  })
})
