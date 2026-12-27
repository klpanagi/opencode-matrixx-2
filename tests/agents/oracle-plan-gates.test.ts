import { describe, expect, test } from "bun:test"
import {
  ORACLE_BEHAVIORAL_SUMMARY,
  ORACLE_PLAN_GENERATION,
  ORACLE_SYSTEM_PROMPT,
  SMITH_MAX_REVIEW_ROUNDS,
  createOracleHighAccuracyMode,
  createOracleSystemPrompt,
  resolveSmithMaxReviewRounds,
} from "../../src/agents/definitions/oracle"

describe("Oracle strict plan gates — Seraph always", () => {
  test("ORACLE_PLAN_GENERATION drops the complexity gate, bypass, and opt-in Smith choice", () => {
    //#given the plan generation prompt with strict gates
    const prompt = ORACLE_PLAN_GENERATION

    //#when scanned for the removed gated/opt-in behaviors
    const removed = [
      "Complexity ≥ 3",
      "Seraph bypassed",
      "Trivial/Simple bypass",
      "High Accuracy Review",
      "Ask user about high accuracy mode",
      "If high accuracy",
      "Final Choice Presentation",
    ]

    //#then none of the removed gated strings survive
    for (const phrase of removed) {
      expect(prompt).not.toContain(phrase)
    }
  })

  test("Seraph consultation is unconditional before planning with a recorded strict_gates.seraph opt-out", () => {
    //#given the plan generation prompt
    const prompt = ORACLE_PLAN_GENERATION

    //#when scanned for unconditional Seraph wording
    //#then Seraph is always consulted before planning, with one explicit opt-out
    expect(prompt).toContain("Pre-Generation: Seraph Consultation (ALWAYS)")
    expect(prompt).toContain("BEFORE generating the plan")
    expect(prompt).toContain("consult Seraph unconditionally")
    expect(prompt).toContain("process.strict_gates.seraph === false")
    expect(prompt).toContain("record the explicit opt-out in the summary")
    expect(prompt).toContain("Seraph always runs before planning")
  })

  test("Seraph delegation snippet and async delegation policy remain intact", () => {
    //#given the plan generation prompt
    const prompt = ORACLE_PLAN_GENERATION

    //#when scanned for the delegation instructions
    //#then the async Seraph snippet is preserved
    expect(prompt).toContain('agent="seraph"')
    expect(prompt).toContain("ASYNC DELEGATION POLICY (MANDATORY")
    expect(prompt).toContain("session_read(session_id=seraphTask.sessionID)")
  })
})

describe("Oracle strict plan gates — task list", () => {
  test("task list ends at plan-7 with Smith always after the plan and no high-accuracy question", () => {
    //#given the plan generation prompt task list
    const prompt = ORACLE_PLAN_GENERATION

    //#when scanned for the regenerated plan-1..plan-7 list
    //#then Smith is plan-6 (always) and draft cleanup is plan-7
    expect(prompt).toContain("plan-1: Consult Seraph for gap analysis (always)")
    expect(prompt).toContain("plan-6: Submit to Smith and iterate until OKAY (ALWAYS after plan)")
    expect(prompt).toContain("plan-7: Delete draft file and guide user to /start-work")
    expect(prompt).not.toContain("plan-8")
    expect(prompt).not.toContain("plan-6: Ask user")
    expect(prompt).not.toContain("plan-7: If high accuracy")
  })

  test("Smith always runs after decisions resolve unless strict_gates.smith is explicitly false", () => {
    //#given the plan generation prompt handoff section
    const prompt = ORACLE_PLAN_GENERATION

    //#when scanned for the post-plan Smith handoff
    //#then Smith always runs with one explicit recorded opt-out
    expect(prompt).toContain("Smith ALWAYS runs after the plan")
    expect(prompt).toContain("process.strict_gates.smith === false")
    expect(prompt).toContain("DO NOT ask the user whether to review")
  })
})

describe("Oracle strict plan gates — Smith review mode", () => {
  test("is titled as Smith review always after plan, never opt-in", () => {
    //#given the Smith review prompt
    const prompt = createOracleHighAccuracyMode()

    //#when scanned for the retitled always-on framing
    //#then the old user-requested wording is gone and the opt-out is named
    expect(prompt).toContain("# PHASE 3: SMITH REVIEW (ALWAYS AFTER PLAN)")
    expect(prompt).toContain("process.strict_gates.smith === false")
    expect(prompt).not.toContain("If User Requested")
    expect(prompt).not.toContain("When user requests high accuracy")
  })

  test("keeps the four exits, the 8-round ceiling, and config resolution", () => {
    //#given the Smith review prompt and its export constants
    const prompt = createOracleHighAccuracyMode()

    //#when checking the stopping rules
    //#then all four exits and the default ceiling survive
    expect(SMITH_MAX_REVIEW_ROUNDS).toBe(8)
    expect(prompt).toContain("OKAY")
    expect(prompt).toContain("CONVERGED")
    expect(prompt).toContain("STALL")
    expect(prompt).toContain("CEILING")
    expect(prompt).toContain("round <= 8")
    expect(prompt).toContain("trim_required")
  })

  test("resolveSmithMaxReviewRounds still honors configured ceilings", () => {
    //#given resolved config values
    const defaultRounds = resolveSmithMaxReviewRounds(undefined)
    const configuredRounds = resolveSmithMaxReviewRounds({ plans: { smith_max_review_rounds: 5 } })
    const configuredPrompt = createOracleSystemPrompt({ plans: { smith_max_review_rounds: 5 } })

    //#when resolving the effective ceiling
    //#then the default stays 8 and configured values flow into the prompt
    expect(defaultRounds).toBe(8)
    expect(configuredRounds).toBe(5)
    expect(configuredPrompt).toContain("round <= 5")
    expect(ORACLE_SYSTEM_PROMPT).toContain("# PHASE 3: SMITH REVIEW (ALWAYS AFTER PLAN)")
  })
})

describe("Oracle strict plan gates — behavioral summary", () => {
  test("keeps Seraph Before Plan and drops Choice-Based Handoff", () => {
    //#given the Oracle behavioral summary
    const summary = ORACLE_BEHAVIORAL_SUMMARY

    //#when scanned for the strict-gate principles
    //#then Seraph-before-plan stays and the choice handoff is gone
    expect(summary).toContain("Seraph Before Plan")
    expect(summary).not.toContain("Choice-Based Handoff")
    expect(summary).not.toContain("High Accuracy Review")
    expect(summary).not.toContain("User chooses")
  })

  test("describes always-on Seraph and Smith transitions plus loop-exit handoff", () => {
    //#given the Oracle behavioral summary table
    const summary = ORACLE_BEHAVIORAL_SUMMARY

    //#when scanned for the new phase rows
    //#then transitions and handoff reflect strict gates
    expect(summary).toContain("Summon Seraph (always) → Generate plan → Present summary → Submit to Smith (always)")
    expect(summary).toContain(
      "Always after plan (unless process.strict_gates.smith=false opt-out recorded)",
    )
    expect(summary).toContain("Smith approved / loop exited (OKAY/CONVERGED/STALL/CEILING)")
  })

  test("the assembled system prompt contains no removed gated or choice wording", () => {
    //#given the full Oracle system prompt
    const prompt = ORACLE_SYSTEM_PROMPT

    //#when scanned for the removed opt-in behavior
    //#then none of it leaks through the assembled prompt
    expect(prompt).not.toContain("Complexity ≥ 3")
    expect(prompt).not.toContain("Seraph bypassed")
    expect(prompt).not.toContain("High Accuracy Review")
    expect(prompt).not.toContain("Ask user about high accuracy mode")
  })
})
