/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import {
  aggregateVoters,
  clusterAnswers,
  deterministicConsensus,
  dissentingAnswers,
  normalizeAnswer,
} from "../../../src/tools/assembly/aggregator"
import type { VoterResult } from "../../../src/tools/assembly/types"

function voter(index: number, answer: string, confidence = 0.8): VoterResult {
  return {
    voterIndex: index,
    modelLabel: `p${index}:m`,
    status: "completed",
    verdict: { answer, confidence, keyPoints: [], assumptions: [], caveats: [] },
  }
}

describe("normalizeAnswer", () => {
  test("lowercases, strips punctuation and collapses whitespace", () => {
    //#given
    const raw = "  Ship It!  "
    //#when
    const normalized = normalizeAnswer(raw)
    //#then
    expect(normalized).toBe("ship it")
  })
})

describe("clusterAnswers", () => {
  test("groups exact and fuzzy matches", () => {
    //#given
    const entries = [
      { index: 0, answer: "Approve the plan" },
      { index: 1, answer: "approve the plan." },
      { index: 2, answer: "Reject the plan" },
    ]
    //#when
    const clusters = clusterAnswers(entries)
    //#then
    expect(clusters).toHaveLength(2)
    expect(clusters[0].voters).toEqual([0, 1])
    expect(clusters[0].share).toBeCloseTo(2 / 3)
  })

  test("merges a compact verdict with a verbose answer that embeds it", () => {
    //#given one voter answered with prose instead of the bare canonical label
    const entries = [
      { index: 0, answer: "391" },
      { index: 1, answer: "391" },
      { index: 2, answer: "17 * 23 = 391. Simple arithmetic. Verify: 17*23 = 17*20 +" },
    ]
    //#when
    const clusters = clusterAnswers(entries)
    //#then
    expect(clusters).toHaveLength(1)
    expect(clusters[0].voters).toEqual([0, 1, 2])
    expect(clusters[0].share).toBeCloseTo(1)
  })

  test("does not merge across a polarity flip introduced by the verbose answer", () => {
    //#given a negation appears only in the longer answer
    const entries = [
      { index: 0, answer: "ship" },
      { index: 1, answer: "do not ship" },
    ]
    //#when
    const clusters = clusterAnswers(entries)
    //#then
    expect(clusters).toHaveLength(2)
  })

  test("does not force-merge two comparable-length answers", () => {
    //#given two answers of similar length differing by one word
    const entries = [
      { index: 0, answer: "approve the plan" },
      { index: 1, answer: "reject the plan" },
    ]
    //#when
    const clusters = clusterAnswers(entries)
    //#then
    expect(clusters).toHaveLength(2)
  })

  test("merges a fuzzy chain by matching any cluster member", () => {
    //#given A~B and B~C, but A and C are not directly similar
    const entries = [
      { index: 0, answer: "a b c d e f g h i" },
      { index: 1, answer: "a b c d e f g h i j k" },
      { index: 2, answer: "a b c d e f g h j k l" },
    ]
    //#when
    const clusters = clusterAnswers(entries)
    //#then
    expect(clusters).toHaveLength(1)
    expect(clusters[0].voters).toEqual([0, 1, 2])
  })
})

describe("aggregateVoters", () => {
  test("computes plurality agreement and confidence", () => {
    //#given
    const voters = [voter(0, "yes", 0.9), voter(1, "yes", 0.8), voter(2, "no", 0.7)]
    //#when
    const aggregation = aggregateVoters(voters)
    //#then
    expect(aggregation.leading?.answer).toBe("yes")
    expect(aggregation.agreement).toBeCloseTo(2 / 3)
    expect(aggregation.completed).toBe(3)
    expect(aggregation.quorumMet).toBe(true)
    expect(aggregation.confidence).toBe("medium")
  })

  test("counts a verbose prose vote toward full agreement", () => {
    //#given two bare verdicts and one prose answer embedding the same value
    const voters = [
      voter(0, "391", 1.0),
      voter(1, "391", 1.0),
      voter(2, "17 * 23 = 391. Simple arithmetic. Verify: 17*23 = 17*20 +", 1.0),
    ]
    //#when
    const aggregation = aggregateVoters(voters)
    //#then
    expect(aggregation.leading?.voters).toEqual([0, 1, 2])
    expect(aggregation.agreement).toBeCloseTo(1)
    expect(aggregation.completed).toBe(3)
    expect(aggregation.confidence).toBe("high")
  })

  test("treats failed voters as abstentions and fails quorum", () => {
    //#given
    const voters = [
      voter(0, "yes", 0.9),
      { voterIndex: 1, modelLabel: "p1:m", status: "timeout" as const, error: "timeout" },
    ]
    //#when
    const aggregation = aggregateVoters(voters)
    //#then
    expect(aggregation.completed).toBe(1)
    expect(aggregation.quorumMet).toBe(false)
    expect(aggregation.agreement).toBe(1)
    // A single surviving voter must never read as high confidence.
    expect(aggregation.confidence).toBe("low")
    expect(aggregation.score).toBeLessThanOrEqual(0.5)
  })

  test("requires a proportional quorum, not just two of many voters", () => {
    //#given 5 requested voters, only 2 complete and agree
    const voters = [
      voter(0, "yes", 0.9),
      voter(1, "yes", 0.9),
      { voterIndex: 2, modelLabel: "p2:m", status: "timeout" as const, error: "timeout" },
      { voterIndex: 3, modelLabel: "p3:m", status: "error" as const, error: "boom" },
      { voterIndex: 4, modelLabel: "p4:m", status: "error" as const, error: "boom" },
    ]
    //#when
    const aggregation = aggregateVoters(voters)
    //#then
    expect(aggregation.quorumRequired).toBe(3)
    expect(aggregation.quorumMet).toBe(false)
    expect(aggregation.confidence).toBe("low")
  })

  test("returns no verdict when every voter failed", () => {
    //#given
    const voters = [
      { voterIndex: 0, modelLabel: "p0:m", status: "error" as const, error: "boom" },
      { voterIndex: 1, modelLabel: "p1:m", status: "error" as const, error: "boom" },
    ]
    //#when
    const aggregation = aggregateVoters(voters)
    //#then
    expect(aggregation.leading).toBeNull()
    expect(aggregation.confidence).toBe("low")
    expect(deterministicConsensus(aggregation)).toBe("No voter produced a usable verdict.")
  })
})

describe("dissentingAnswers", () => {
  test("lists non-leading clusters with counts", () => {
    //#given
    const aggregation = aggregateVoters([voter(0, "a"), voter(1, "a"), voter(2, "b")])
    //#when
    const dissent = dissentingAnswers(aggregation)
    //#then
    expect(dissent).toEqual(["b (1/3)"])
  })
})
