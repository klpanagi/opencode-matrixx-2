/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { buildContextModeRoutingBlock, buildFallbackRoutingBlock } from "../../../../src/features/context-injection/routing"
import { _setCtxToolsForTesting } from "../../../../src/shared/policy/context-mode-enforcement"

const V1_NAMES = ["ctx_batch_execute", "ctx_execute_file", "ctx_fetch_and_index"]

describe("phase0 V2 mapping: routing block", () => {
  beforeEach(() => {
    //#given
    // Simulate ctx tools present so the full (non-fallback) routing block renders
    _setCtxToolsForTesting(true)
  })

  afterEach(() => {
    _setCtxToolsForTesting(null)
  })

  test("routing block contains no V1 tool names", () => {
    //#given
    const block = buildContextModeRoutingBlock()
    //#when
    const leftovers = V1_NAMES.filter((n) => block.includes(n))
    //#then
    expect(leftovers).toEqual([])
  })

  test("routing block PROCESSING tier uses ctx_execute with file param", () => {
    //#given
    const block = buildContextModeRoutingBlock()
    //#when
    const processing = block.slice(block.indexOf("3. PROCESSING"))
    //#then
    expect(processing).toContain("ctx_execute")
    expect(processing).not.toContain("ctx_execute_file")
  })

  test("routing block GATHER tier uses ctx_batch (V2 rename)", () => {
    //#given
    const block = buildContextModeRoutingBlock()
    //#when
    const gather = block.slice(block.indexOf("1. GATHER"), block.indexOf("2. FOLLOW-UP"))
    //#then
    expect(gather).toContain("ctx_batch")
    expect(gather).not.toContain("ctx_batch_execute")
  })

  test("routing block web tier names Code Mode fetch and uses ctx_index then ctx_search", () => {
    //#given
    const block = buildContextModeRoutingBlock()
    //#when
    const webLine = block.split("\n").find((l) => l.includes("Code Mode fetch")) ?? ""
    //#then
    expect(webLine).toContain("ctx_index")
    expect(webLine).toContain("ctx_search")
    expect(webLine).not.toContain("ctx_fetch_and_index")
    expect(block).not.toContain("WebFetch")
  })

  test("fallback routing block web tier keeps small-pages guidance without bare WebFetch", () => {
    //#given
    const block = buildFallbackRoutingBlock()
    //#when
    const webLine = block.split("\n").find((l) => l.includes("Code Mode fetch")) ?? ""
    //#then
    expect(webLine).toContain("small pages")
    expect(block).not.toContain("WebFetch")
  })
})
