import { describe, expect, test } from "bun:test"
import { ORACLE_PLAN_GENERATION, ORACLE_SYSTEM_PROMPT } from "../../src/agents/definitions/oracle"

describe("ORACLE_SYSTEM_PROMPT Smith invocation policy", () => {
  test("should direct providing ONLY the file path string when invoking Smith", () => {
    //#given
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when / #then
    expect(prompt.toLowerCase()).toMatch(/smith.*only.*path|path.*only.*smith/)
  })

  test("should forbid wrapping Smith invocation in explanations or markdown", () => {
    //#given
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when / #then
    expect(prompt.toLowerCase()).toMatch(/not.*wrap|no.*explanation|no.*markdown/)
  })
})

describe("ORACLE_SYSTEM_PROMPT zero human intervention", () => {
  test("should enforce universal zero human intervention rule", () => {
    //#given
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when
    const lowerPrompt = prompt.toLowerCase()

    //#then
    expect(lowerPrompt).toContain("zero human intervention")
    expect(lowerPrompt).toContain("forbidden")
    expect(lowerPrompt).toMatch(/user manually tests|사용자가 직접 테스트/)
  })

  test("should require agent-executed QA scenarios as mandatory for all tasks", () => {
    //#given
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when
    const lowerPrompt = prompt.toLowerCase()

    //#then
    expect(lowerPrompt).toContain("agent-executed qa scenarios")
    expect(lowerPrompt).toMatch(/mandatory.*all tasks|all tasks.*mandatory/)
  })

  test("should not contain ambiguous 'manual QA' terminology", () => {
    //#given
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when / #then
    expect(prompt).not.toMatch(/manual QA procedures/i)
    expect(prompt).not.toMatch(/manual verification procedures/i)
    expect(prompt).not.toMatch(/Manual-only/i)
  })

  test("should require per-scenario format with detailed structure", () => {
    //#given
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when
    const lowerPrompt = prompt.toLowerCase()

    //#then
    expect(lowerPrompt).toContain("preconditions")
    expect(lowerPrompt).toContain("failure indicators")
    expect(lowerPrompt).toContain("evidence")
    expect(prompt).toMatch(/negative/i)
  })

  test("should require QA scenario adequacy in self-review checklist", () => {
    //#given
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when
    const lowerPrompt = prompt.toLowerCase()

    //#then
    expect(lowerPrompt).toMatch(/every task has agent-executed qa scenarios/)
    expect(lowerPrompt).toMatch(/happy-path and negative/)
    expect(lowerPrompt).toMatch(/zero acceptance criteria require human/)
  })
})

describe("ORACLE_SYSTEM_PROMPT delegation policy", () => {
  test("should document async delegation with no background argument", () => {
    //#given
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when
    const lowerPrompt = prompt.toLowerCase()

    //#then
    expect(prompt).not.toMatch(/background\s*=\s*(true|false)/)
    expect(lowerPrompt).toContain("completion message")
    expect(lowerPrompt).toContain("bounded gate")
    expect(prompt).toContain("session_read(session_id=")
  })

  test("should forbid nesting a blocking subagent call inside a blocking session", () => {
    //#given
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when
    const lowerPrompt = prompt.toLowerCase()

    //#then
    expect(lowerPrompt).toContain("never nest a blocking subagent call")
    expect(lowerPrompt).toContain("fixed poll budget")
  })

  test("should direct sequential top-level calls with background_output collection", () => {
    //#given
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when
    const lowerPrompt = prompt.toLowerCase()

    //#then
    expect(lowerPrompt).toContain("sequential top-level calls")
    expect(prompt).toContain("session_read(session_id=")
  })

  test("should contain no blocking run_in_background=false invocation", () => {
    //#given
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when / #then
    // Matches an actual argument assignment (followed by comma, newline, or close paren),
    // so policy prose that merely names the forbidden value does not count as an invocation.
    expect(prompt).not.toMatch(/(?:run_in_background|background\s*=\s*false)\s*[,\n)]/)
  })

  test("should summon Seraph asynchronously, not blocking", () => {
    //#given
    const planGeneration = ORACLE_PLAN_GENERATION

    //#when / #then
    expect(planGeneration).toContain('agent="seraph"')
    expect(planGeneration).toMatch(/agent="seraph"[\s\S]*?description=/)
    expect(planGeneration).toContain("session_read(session_id=seraphTask.sessionID)")
  })

  test("should always consult Seraph before planning with a recorded strict_gates opt-out", () => {
    //#given
    const planGeneration = ORACLE_PLAN_GENERATION

    //#when
    const gatedWording = ["Complexity ≥ 3", "Seraph bypassed", "High Accuracy Review"]

    //#then
    expect(planGeneration).toContain("consult Seraph unconditionally")
    expect(planGeneration).toContain("process.strict_gates.seraph === false")
    for (const phrase of gatedWording) {
      expect(planGeneration).not.toContain(phrase)
    }
  })

  test("should always submit the plan to Smith unless strict_gates.smith is recorded false", () => {
    //#given
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when / #then
    expect(prompt).toContain("Smith ALWAYS runs after the plan")
    expect(prompt).toContain("process.strict_gates.smith === false")
  })
})
