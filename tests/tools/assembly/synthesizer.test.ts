/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { aggregateVoters } from "../../../src/tools/assembly/aggregator"
import { narrateConsensus } from "../../../src/tools/assembly/synthesizer"
import type { VoterResult } from "../../../src/tools/assembly/types"
import { assistantMessage, createFakeAssemblyClient, userMessage } from "./fake-client"

const SYNTHESIZER = { providerID: "anthropic", modelID: "claude" }

const VOTERS: VoterResult[] = [
  {
    voterIndex: 0,
    modelLabel: "a:m1",
    status: "completed",
    verdict: { answer: "ship it", confidence: 0.8, keyPoints: ["fast"], assumptions: [], caveats: [] },
  },
  {
    voterIndex: 1,
    modelLabel: "b:m2",
    status: "completed",
    verdict: { answer: "ship it", confidence: 0.7, keyPoints: ["cheap"], assumptions: [], caveats: [] },
  },
]

describe("narrateConsensus", () => {
  test("returns the narrator output when it completes", async () => {
    //#given
    const { client, calls } = createFakeAssemblyClient([
      [userMessage(), assistantMessage("## Verdict\nShip it.")],
    ])
    const aggregation = aggregateVoters(VOTERS)
    //#when
    const text = await narrateConsensus(client, "q?", VOTERS, aggregation, SYNTHESIZER, 1, "parent-1")
    //#then
    expect(text).toContain("Ship it.")
    expect(calls.create).toHaveLength(1)
    const body = calls.create[0]
    expect(body.title).toBe("assembly-narrator-round-1")
    const permissions = body.permissions as { action: string }[]
    expect(permissions.some((rule) => rule.action === "write")).toBe(true)
  })

  test("falls back to a deterministic summary on timeout", async () => {
    //#given
    const { client } = createFakeAssemblyClient([[userMessage()]])
    const aggregation = aggregateVoters(VOTERS)
    //#when
    const text = await narrateConsensus(client, "q?", VOTERS, aggregation, SYNTHESIZER, 1, "parent-1", {
      timeoutMs: 40,
      pollIntervalMs: 5,
    })
    //#then
    expect(text).toContain("**Verdict**: ship it")
    expect(text).toContain("100% of 2")
  })

  test("returns the no-verdict fallback when aggregation is empty", async () => {
    //#given
    const { client, calls } = createFakeAssemblyClient([])
    const aggregation = aggregateVoters([])
    //#when
    const text = await narrateConsensus(client, "q?", [], aggregation, SYNTHESIZER, 1, "parent-1")
    //#then
    expect(text).toBe("No voter produced a usable verdict.")
    expect(calls.create).toHaveLength(0)
  })
})
