/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test"
import { _resetMcpStartupFailuresForTesting, setMcpStartupFailures } from "../../src/mcps/mcp-startup-state"
import { buildMcpStartupNotice, getMcpStartupNotice } from "../../src/mcps/mcp-startup-notice"

afterEach(() => {
  _resetMcpStartupFailuresForTesting()
})

describe("buildMcpStartupNotice", () => {
  test("empty failures → no notice (silent when healthy)", async () => {
    //#given
    const failures: { name: string; error: string }[] = []

    //#when
    const notice = buildMcpStartupNotice(failures)

    //#then
    expect(notice).toBeUndefined()
  })

  test("a failed MCP server surfaces its name and error without availability claims", async () => {
    //#given a context7 failure carrying an install hint
    const failures = [
      {
        name: "context7",
        error: "remote endpoint unreachable; set CONTEXT7_API_KEY or check the network",
      },
    ]

    //#when
    const notice = buildMcpStartupNotice(failures)

    //#then
    expect(notice).toBeDefined()
    expect(notice).toContain("[mcp-startup] context7 MCP is disabled:")
    expect(notice).toContain("CONTEXT7_API_KEY")
    expect(notice).not.toContain("available for use")
    expect(notice).not.toContain("ready to use")
  })

  test("never mentions the retired document_reader MCP", async () => {
    //#given a failure list that still names the retired server
    const failures = [{ name: "document_reader", error: "legacy entry" }]

    //#when
    const notice = buildMcpStartupNotice(failures) ?? ""

    //#then the retired MCP's uvx remediation text is gone
    expect(notice).toContain("document_reader MCP is disabled: legacy entry")
    expect(notice).not.toContain("document_reader_convert_to_markdown")
    expect(notice).not.toContain("markitdown-mcp")
    expect(notice).not.toContain("astral.sh/uv")
  })
})

describe("getMcpStartupNotice", () => {
  test("reads failures from startup state; silent when state empty", async () => {
    //#given
    _resetMcpStartupFailuresForTesting()

    //#when
    const notice = getMcpStartupNotice()

    //#then
    expect(notice).toBeUndefined()
  })

  test("emits notice when startup state holds the uvx failure", async () => {
    //#given
    setMcpStartupFailures([
      {
        name: "document_reader",
        error:
          "uvx (uv package manager) not found in PATH. Install with: curl -LsSf https://astral.sh/uv/install.sh | sh",
      },
    ])

    //#when
    const notice = getMcpStartupNotice()

    //#then
    expect(notice).toBeDefined()
    expect(notice).toContain("uvx")
    expect(notice).toContain("astral.sh/uv/install.sh")
  })
})
