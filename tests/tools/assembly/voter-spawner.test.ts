/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { VOTER_TIMEOUT_MS } from "../../../src/tools/assembly/constants"
import { parseVoterVerdict, spawnVoters } from "../../../src/tools/assembly/voter-spawner"
import { assistantMessage, createFakeAssemblyClient, userMessage } from "./fake-client"

const PROVIDERS = [
  { providerID: "anthropic", modelID: "claude" },
  { providerID: "openai", modelID: "gpt" },
]

function verdict(answer: string, confidence = 0.8) {
  return JSON.stringify({ answer, confidence, keyPoints: ["k"], assumptions: [], caveats: [] })
}

describe("parseVoterVerdict", () => {
  test("parses fenced JSON", () => {
    //#given
    const text = `Here you go:\n\`\`\`json\n${verdict("ship it", 0.9)}\n\`\`\``
    //#when
    const parsed = parseVoterVerdict(text)
    //#then
    expect(parsed.answer).toBe("ship it")
    expect(parsed.confidence).toBe(0.9)
    expect(parsed.keyPoints).toEqual(["k"])
  })

  test("normalizes a 0-100 confidence", () => {
    //#given
    const text = verdict("yes", 85)
    //#when
    const parsed = parseVoterVerdict(text)
    //#then
    expect(parsed.confidence).toBeCloseTo(0.85)
  })

  test("skips a heading-only line when JSON is missing", () => {
    //#given
    const text = "## Verdict\nDo not ship\nmore text"
    //#when
    const parsed = parseVoterVerdict(text)
    //#then
    expect(parsed.answer).toBe("Do not ship")
    expect(parsed.confidence).toBe(0.5)
  })

  test("rejects a whitespace-only answer and falls back", () => {
    //#given
    const text = JSON.stringify({ answer: "   ", confidence: 0.9, keyPoints: [] })
    //#when
    const parsed = parseVoterVerdict(text)
    //#then
    expect(parsed.answer).toBe("No verdict")
  })

  test("clamps an off-spec confidence above 1 but below 10 to one", () => {
    //#given
    const text = verdict("yes", 1.5)
    //#when
    const parsed = parseVoterVerdict(text)
    //#then
    expect(parsed.confidence).toBe(1)
  })
})

describe("spawnVoters", () => {
  test("fans out read-only voters and parses verdicts", async () => {
    //#given
    const { client, calls } = createFakeAssemblyClient([
      [userMessage(), assistantMessage(verdict("a"))],
      [userMessage(), assistantMessage(verdict("b"))],
    ])
    //#when
    const results = await spawnVoters(client, "q?", PROVIDERS, "parent-1")
    //#then
    expect(results).toHaveLength(2)
    expect(results[0].status).toBe("completed")
    expect(results[0].verdict?.answer).toBe("a")
    expect(calls.create).toHaveLength(2)
    for (const body of calls.create) {
      expect(body.parentID).toBe("parent-1")
      expect(body.agent).toBe("mouse")
      expect(Array.isArray(body.permissions)).toBe(true)
    }
    const permissions = calls.create[0].permissions as { action: string; effect: string }[]
    expect(permissions.some((rule) => rule.action === "shell" && rule.effect === "deny")).toBe(true)
  })

  test("maps spawn failure to an error voter without hanging siblings", async () => {
    //#given
    const { client } = createFakeAssemblyClient([[userMessage(), assistantMessage(verdict("a"))]])
    const failingClient = {
      session: {
        ...client.session,
        create: async () => {
          throw new Error("denied")
        },
      },
    }
    //#when
    const results = await spawnVoters(failingClient, "q?", PROVIDERS, "parent-1")
    //#then
    expect(results).toHaveLength(2)
    for (const result of results) {
      expect(result.status).toBe("error")
      expect(result.error).toContain("denied")
    }
  })

  test("maps a hung voter to timeout", async () => {
    //#given
    const { client, calls } = createFakeAssemblyClient([[userMessage()], [userMessage()]])
    //#when
    const results = await spawnVoters(client, "q?", PROVIDERS, "parent-1", {
      timeoutMs: 40,
      pollIntervalMs: 5,
    })
    //#then
    expect(results[0].status).toBe("timeout")
    expect(results[0].error).toBe("Voter 1 timed out after 40ms")
    expect(calls.interrupt).toHaveLength(2)
  })

  test("returns aborted voters when the signal is already aborted", async () => {
    //#given
    const { client } = createFakeAssemblyClient([[userMessage()], [userMessage()]])
    const controller = new AbortController()
    controller.abort(new Error("stop"))
    //#when
    const results = await spawnVoters(client, "q?", PROVIDERS, "parent-1", {
      timeoutMs: VOTER_TIMEOUT_MS,
      pollIntervalMs: 5,
      signal: controller.signal,
    })
    //#then
    expect(results.every((result) => result.status === "error")).toBe(true)
    expect(results[0].error).toContain("aborted")
  })

  test("starts a queued voter as soon as one slot frees instead of batching", async () => {
    //#given three voters, two slots, first hangs
    const providers = [
      { providerID: "p1", modelID: "m1" },
      { providerID: "p2", modelID: "m2" },
      { providerID: "p3", modelID: "m3" },
    ]
    const { client, calls } = createFakeAssemblyClient([
      [userMessage()],
      [userMessage(), assistantMessage(verdict("b"))],
      [userMessage(), assistantMessage(verdict("c"))],
    ])
    //#when
    const run = spawnVoters(client, "q?", providers, "parent-1", {
      timeoutMs: 200,
      pollIntervalMs: 5,
      maxConcurrency: 2,
    })
    await Bun.sleep(30)
    //#then the third voter started without waiting for the hung first
    expect(calls.create).toHaveLength(3)
    const results = await run
    expect(results[0].status).toBe("timeout")
    expect(results[1].status).toBe("completed")
    expect(results[2].status).toBe("completed")
  })

  test("includes peer context in debate rounds", async () => {
    //#given
    const { client, calls } = createFakeAssemblyClient([
      [userMessage(), assistantMessage(verdict("a"))],
      [userMessage(), assistantMessage(verdict("b"))],
    ])
    //#when
    await spawnVoters(client, "q?", PROVIDERS, "parent-1", {
      round: 2,
      peerAnswers: [{ voterIndex: 0, answer: "a", summary: "k" }],
    })
    //#then
    const prompts = calls.prompt as { text?: string }[]
    expect(prompts[1].text).toContain("Debate round 2")
  })
})
