/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { TARGET_TOOLS } from "../../../src/hooks/agent-usage-reminder/constants"

describe("agent-usage-reminder TARGET_TOOLS", () => {
  test("does not include dead webfetch tool name", () => {
    //#given: the normalized target tool set
    const targets = TARGET_TOOLS
    //#when: webfetch membership is checked
    const hasWebfetch = targets.has("webfetch")
    //#then: websearch stays tracked while webfetch is gone
    expect(hasWebfetch).toBe(false)
    expect(targets.has("websearch")).toBe(true)
  })
})
