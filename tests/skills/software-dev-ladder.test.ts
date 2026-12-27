import { describe, expect, test } from "bun:test"
import { GATE_IDS, MODE_REGISTRY, PROCESS_STAGES } from "../../src/features/process-contract"
import { softwareDevSkill } from "../../src/skills/builtin/core/software-dev"

describe("software-dev 7-stage process ladder", () => {
  test("template lists the seven stages in canonical PROCESS_STAGES order", () => {
    //#given template and the process contract stage order
    const template = softwareDevSkill.template

    //#when stage headings are located
    const positions = PROCESS_STAGES.map((stage, index) =>
      template.indexOf(`### Stage ${index + 1} — ${stage}`)
    )

    //#then every stage heading exists and appears in ladder order
    for (const position of positions) expect(position).toBeGreaterThanOrEqual(0)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
  })

  test("template names every canonical gate id", () => {
    //#given template and the process contract gate list
    const template = softwareDevSkill.template

    //#when scanned for each gate id
    //#then every gate id is present in the skill guidance
    for (const gate of GATE_IDS) {
      expect(template).toContain(gate)
    }
  })

  test("template lists every process mode from MODE_REGISTRY", () => {
    //#given template and the mode registry
    const template = softwareDevSkill.template

    //#when scanned for each mode id
    //#then every registered mode is present in the modes table
    for (const modeId of Object.keys(MODE_REGISTRY)) {
      expect(template).toContain(modeId)
    }
  })

  test("template removes the old 6-phase prose and TEAM ROLES table", () => {
    //#given template
    const template = softwareDevSkill.template

    //#when scanned for removed legacy sections
    //#then phase headings, team-roles table, and oracle reviewer pair are absent
    expect(template).not.toContain("PHASE 1: PLAN")
    expect(template).not.toMatch(/## PHASE \d/)
    expect(template).not.toContain("## TEAM ROLES")
    expect(template).not.toContain('subagent(agent="oracle"')
  })

  test("template names the stage-specific gates and actors", () => {
    //#given template
    const template = softwareDevSkill.template

    //#when scanned for stage actors and gates
    //#then plan, execute, verify, review, secure, and ship guidance is present
    expect(template).toContain("seraph")
    expect(template).toContain("smith")
    expect(template).toContain("plan_create")
    expect(template).toContain("tdd-enforcer")
    expect(template).toContain("lsp_diagnostics")
    expect(template).toContain("merovingian")
    expect(template).toContain("review-work")
    expect(template).toContain("sentinel")
    expect(template).toContain("security-audit")
  })
})
