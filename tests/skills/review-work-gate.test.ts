import { describe, expect, test } from "bun:test"
import { reviewWorkSkill } from "../../src/skills/builtin/core/review-work"
import { softwareDevSkill } from "../../src/skills/builtin/core/software-dev"

describe("review-work 6-agent panel seats + final-only review (no per-task gate)", () => {
  test("header count is 6-agent, consistent with 6-agent body", () => {
    //#given template
    const template = reviewWorkSkill.template

    //#when header scanned
    //#then header says 6-Agent and no stale five-count remains
    expect(template).toMatch(/# Review Work - 6-Agent/)
    expect(template).not.toMatch(new RegExp("5" + "-agent", "i"))
  })

  test("Phase 1 launches all 6 agents", () => {
    //#given template
    const template = reviewWorkSkill.template

    //#when Phase 1 scanned
    //#then launch count is 6
    expect(template).toMatch(/Launch 6 Agents/)
    expect(template).toMatch(/Launch ALL 6/)
  })

  test("template states there is NO per-task review gate and the full panel runs once, final-only, after the verify phase", () => {
    //#given template
    const template = reviewWorkSkill.template

    //#when scanned for final-only panel scope
    //#then no per-task gate; full 6-agent panel runs once after verify / all tasks complete
    expect(template).toMatch(/no per-task review gate/i)
    expect(template).toMatch(/full 6-agent/i)
    expect(template).toMatch(/once/i)
    expect(template).toMatch(/final-only/i)
    expect(template).toMatch(/after the verify phase|all tasks complete/i)
  })

  test("per-task lightweight Oracle gate is absent", () => {
    //#given template
    const template = reviewWorkSkill.template

    //#when scanned for the removed per-task gate
    //#then legacy gate heading, Oracle reviewer, and block semantics are gone
    expect(template).not.toContain("Per-Task Lightweight Reviewer Gate")
    expect(template).not.toMatch(/1 Oracle|single Oracle/i)
    expect(template).not.toMatch(/dependents? blocked until/i)
  })

  test("seats 1 and 3 launch merovingian and no oracle launch remains", () => {
    //#given template
    const template = reviewWorkSkill.template

    //#when launch blocks scanned
    //#then Agent 1 and Agent 3 bind to merovingian and zero Oracle spawns exist
    expect(template).not.toContain('agent="oracle"')
    expect(template).not.toMatch(/oracle/i)
    expect(template).toContain("### Agent 1: Goal & Constraint Verification (Merovingian)")
    expect(template).toContain("### Agent 3: Code Quality Review (Merovingian)")
    const merovingianLaunches = template.match(/agent="merovingian"/g) ?? []
    expect(merovingianLaunches.length).toBeGreaterThanOrEqual(2)
    expect(template.match(/agent="sentinel"/g) ?? []).toHaveLength(1)
    expect(template.match(/agent="mouse-the-one"/g) ?? []).toHaveLength(3)
  })

  test("panel table maps seats to agents: 1/3 merovingian, 4 sentinel, 2/5/6 mouse-the-one", () => {
    //#given template
    const template = reviewWorkSkill.template

    //#when roster table scanned
    //#then every seat has the expected agent
    expect(template).toContain("| 1 | Goal Verifier | merovingian | Did we build what was asked? |")
    expect(template).toContain("| 2 | QA Executor | mouse-the-one | Does it actually work? |")
    expect(template).toContain("| 3 | Code Reviewer | merovingian | Is the code well-written? |")
    expect(template).toContain("| 4 | Security Auditor | Sentinel | Is it secure? |")
    expect(template).toContain("| 5 | Context Miner | mouse-the-one | Did we miss any context? |")
    expect(template).toContain("| 6 | AI Slop Detector | mouse-the-one | Remove AI-generated code smells |")
  })

  test("final report verdict rows 1 and 3 list merovingian", () => {
    //#given template
    const template = reviewWorkSkill.template

    //#when final report table scanned
    //#then rows 1 and 3 use merovingian and no Oracle remains
    expect(template).toMatch(/\| 1 \| Goal & Constraint Verification \| merovingian \| PASS\/FAIL \|/)
    expect(template).toMatch(/\| 3 \| Code Quality \| merovingian \| PASS\/FAIL \|/)
    expect(template).not.toMatch(/\| Oracle \|/)
  })

  test("mouse-the-one seats carry tdd-enforcer for the TDD gate", () => {
    //#given template
    const template = reviewWorkSkill.template
    //#when seat launch blocks are scanned
    //#then every mouse-the-one seat requests tdd-enforcer and the disabled caveat is documented
    expect(template).toContain('load_skills=["playwright", "dev-browser", "tdd-enforcer"]')
    expect(template).toContain('load_skills=["git-master", "tdd-enforcer"]')
    expect(template).toContain('load_skills=["remove-ai-slops", "tdd-enforcer"]')
    expect(template).toMatch(/tdd_enforcer[^\n]*(disabled|off)|when TDD enforcement is disabled/i)
  })
  test("software-dev REVIEW row consistent with 6-agent panel", () => {
    //#given template
    const template = softwareDevSkill.template

    //#when REVIEW row scanned
    //#then 6-agent, zero stale five-count drift
    expect(template).not.toMatch(new RegExp("5" + "-agent", "i"))
    expect(template).toMatch(/6-agent/)
    expect(template).toMatch(/All 6 reviewers PASS/)
  })
})
