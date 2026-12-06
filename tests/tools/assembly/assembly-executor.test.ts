/// <reference types="bun-types" />
import { beforeEach, describe, expect, test } from "bun:test"
import { AssemblyConfigSchema } from "../../../src/config/schema/assembly"
import { executeAssembly } from "../../../src/tools/assembly/assembly-executor"
import { _resetAssemblyCacheForTesting } from "../../../src/tools/assembly/cache"
import { assistantMessage, createFakeAssemblyClient, userMessage } from "./fake-client"

const PROVIDERS = [
  { providerID: "anthropic", modelID: "claude" },
  { providerID: "openai", modelID: "gpt" },
  { providerID: "google", modelID: "gemini" },
]

function makeConfig(overrides: Record<string, unknown> = {}) {
  return AssemblyConfigSchema.parse({ providers: PROVIDERS, synthesizer: PROVIDERS[0], ...overrides })
}

function verdict(answer: string, confidence = 0.8) {
  return JSON.stringify({ answer, confidence, keyPoints: [], assumptions: [], caveats: [] })
}

function voterTranscript(answer: string) {
  return [userMessage(), assistantMessage(verdict(answer))]
}

function narratorTranscript(text: string) {
  return [userMessage(), assistantMessage(text)]
}

beforeEach(() => {
  _resetAssemblyCacheForTesting()
})

describe("executeAssembly", () => {
  test("stops after one round on high agreement", async () => {
    //#given
    const { client, calls } = createFakeAssemblyClient([
      voterTranscript("yes"),
      voterTranscript("yes"),
      voterTranscript("yes"),
      narratorTranscript("Everyone agreed to proceed."),
    ])
    //#when
    const output = await executeAssembly({
      client,
      args: { question: "q?" },
      config: makeConfig({ escalate_below: 0.9 }),
      sessionID: "parent-1",
    })
    //#then
    expect(output.rounds).toHaveLength(1)
    expect(output.metadata.completed).toBe(3)
    expect(output.metadata.confidence).toBe("high")
    expect(output.finalConsensus).toContain("**Verdict**: yes")
    expect(output.finalConsensus).toContain("100% of 3")
    expect(output.finalConsensus).toContain("Everyone agreed to proceed.")
    expect(calls.create).toHaveLength(4)
  })

  test("escalates to a debate round when agreement is below the threshold", async () => {
    //#given
    const { client } = createFakeAssemblyClient([
      voterTranscript("yes"),
      voterTranscript("yes"),
      voterTranscript("no"),
      narratorTranscript("Round one split."),
      voterTranscript("yes"),
      voterTranscript("yes"),
      voterTranscript("yes"),
      narratorTranscript("Round two converged."),
    ])
    //#when
    const output = await executeAssembly({
      client,
      args: { question: "q?" },
      config: makeConfig({ escalate_below: 1, max_rounds: 2 }),
      sessionID: "parent-1",
    })
    //#then
    expect(output.rounds).toHaveLength(2)
    expect(output.rounds[0].aggregation.agreement).toBeCloseTo(2 / 3)
    expect(output.rounds[1].aggregation.agreement).toBe(1)
    expect(output.finalConsensus).toContain("Round two converged.")
  })

  test("reports abstentions and low confidence when every voter fails", async () => {
    //#given
    const { client } = createFakeAssemblyClient([[userMessage()], [userMessage()], [userMessage()]])
    //#when
    const output = await executeAssembly({
      client,
      args: { question: "q?" },
      config: makeConfig({ max_rounds: 1 }),
      sessionID: "parent-1",
      timeouts: { timeoutMs: 60, pollIntervalMs: 5 },
    })
    //#then
    expect(output.metadata.completed).toBe(0)
    expect(output.metadata.quorumMet).toBe(false)
    expect(output.finalConsensus).toContain("**Quorum**: NOT met")
    expect(output.finalConsensus).toContain("## Abstentions")
  })

  test("does not cache an all-failed run", async () => {
    //#given
    const { client, calls } = createFakeAssemblyClient([[userMessage()], [userMessage()], [userMessage()]])
    const config = makeConfig({ max_rounds: 1, cache: { enabled: true } })
    const run = () =>
      executeAssembly({
        client,
        args: { question: "outage?" },
        config,
        sessionID: "parent-1",
        timeouts: { timeoutMs: 30, pollIntervalMs: 5 },
      })
    //#when
    const first = await run()
    const second = await run()
    //#then
    expect(first.metadata.quorumMet).toBe(false)
    expect(second.metadata.cached).toBe(false)
    expect(calls.create).toHaveLength(6)
  })

  test("cache key changes when the escalation policy changes", async () => {
    //#given
    const { client, calls } = createFakeAssemblyClient([
      voterTranscript("yes"),
      voterTranscript("yes"),
      voterTranscript("yes"),
      narratorTranscript("ok"),
      voterTranscript("yes"),
      voterTranscript("yes"),
      voterTranscript("yes"),
      narratorTranscript("ok"),
    ])
    //#when same question, different escalate_below
    await executeAssembly({
      client,
      args: { question: "policy?" },
      config: makeConfig({ escalate_below: 0.9, cache: { enabled: true } }),
      sessionID: "parent-1",
    })
    await executeAssembly({
      client,
      args: { question: "policy?" },
      config: makeConfig({ escalate_below: 0.6, cache: { enabled: true } }),
      sessionID: "parent-1",
    })
    //#then
    expect(calls.create).toHaveLength(8)
  })

  test("cache key changes when the total budget changes", async () => {
    //#given
    const { client, calls } = createFakeAssemblyClient([
      voterTranscript("yes"),
      voterTranscript("yes"),
      voterTranscript("yes"),
      narratorTranscript("ok"),
      voterTranscript("yes"),
      voterTranscript("yes"),
      voterTranscript("yes"),
      narratorTranscript("ok"),
    ])
    const config = makeConfig({ cache: { enabled: true } })
    //#when same question, different budget
    await executeAssembly({ client, args: { question: "budget?", budget_ms: 30_000 }, config, sessionID: "parent-1" })
    await executeAssembly({ client, args: { question: "budget?", budget_ms: 60_000 }, config, sessionID: "parent-1" })
    //#then
    expect(calls.create).toHaveLength(8)
  })

  test("serves repeated runs from the cache when enabled", async () => {
    //#given
    const { client, calls } = createFakeAssemblyClient([
      voterTranscript("yes"),
      voterTranscript("yes"),
      voterTranscript("yes"),
      narratorTranscript("ok"),
    ])
    const config = makeConfig({ cache: { enabled: true } })
    const run = () =>
      executeAssembly({ client, args: { question: "same?" }, config, sessionID: "parent-1" })
    //#when
    const first = await run()
    const second = await run()
    //#then
    expect(first.metadata.cached).toBe(false)
    expect(second.metadata.cached).toBe(true)
    expect(calls.create).toHaveLength(4)
  })
})
