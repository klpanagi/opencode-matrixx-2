import { describe, expect, test } from "bun:test"
import { createSentinelAgent } from "../../src/agents/definitions/sentinel"
import { SECURITY_AUDIT_TEMPLATE } from "../../src/features/builtin-commands/templates/security-audit"
import { securityAuditSkill } from "../../src/skills/builtin/security/security-audit"
import { securityCoreSkill } from "../../src/skills/builtin/security/security-core"
import { securityDastSkill } from "../../src/skills/builtin/security/security-dast"
import { securitySecretsSkill } from "../../src/skills/builtin/security/security-secrets"
import { FindingSchema, LedgerSchema, SeveritySchema } from "../../src/skills/loader/schemas/security-audit"

const sentinelSystem = createSentinelAgent("anthropic/claude-sonnet-4-5").system ?? ""
const canonicalArtifacts = [".matrixx/audits/<run-N>/", "findings.json", "coverage-ledger.json", "report.md"]

describe("security-audit single canonical procedure", () => {
  test("security-audit skill owns the 6-phase procedure", () => {
    //#given the canonical security-audit skill template
    const template = securityAuditSkill.template

    //#when checked for the 6 phases
    //#then every phase heading is present in order
    for (const phase of [1, 2, 3, 4, 5, 6]) {
      expect(template).toContain(`### Phase ${phase}`)
    }
    expect(template).toContain("## 6-PHASE WORKFLOW")
  })

  test("command template is a thin runner with no duplicated procedure", () => {
    //#given the command template
    const template = SECURITY_AUDIT_TEMPLATE

    //#when checked for duplicated phases and delegation
    //#then it delegates to the skill and sentinel without restating phases
    expect(template).not.toContain("### Phase")
    expect(template).not.toMatch(/WHAT TO DO, IN THIS ORDER/i)
    expect(template).toContain("`security-audit` skill")
    expect(template).toContain("`sentinel` agent")
    expect(template).toContain("/security-audit")
    expect(template).toContain("--scope=file|module|project")
    expect(template).toContain("--target")
    expect(template).toContain("--full")
    expect(template).toContain("--budget=N")
    expect(template).toContain("(default: file")
    expect(template).toContain("Scoped-default disclaimer")
    expect(template).toContain("COST WARNING")
    expect(template).toContain("generatedAt")
    expect(template).toContain("FindingStatusSchema")
    expect(template).toContain("LedgerUnitStatusSchema")
    expect(template).toContain("0 clean")
    expect(template).toContain("1 findings")
    expect(template).toContain("2 invalid usage")
    expect(template).toContain("--scope=bogus")
    expect(template).toContain("exit 2")
    expect(template).not.toContain("run-metadata.json")
  })

  test("sentinel delegates the 6-phase procedure to the security-audit skill", () => {
    //#given the sentinel system prompt
    const prompt = sentinelSystem

    //#when checked for a duplicated phased procedure
    //#then sentinel points at the canonical skill instead
    expect(prompt).not.toContain("### Phase")
    expect(prompt).toMatch(/canonical 6-phase procedure is owned by the `security-audit` skill/i)
    expect(prompt).toMatch(/hunter.*verifier|verifier.*hunter/i)
    expect(prompt).not.toContain("run-metadata.json")
  })
})

describe("security-audit unified artifacts", () => {
  test("skill, template, and sentinel name the same artifact paths", () => {
    //#given the three security-audit surfaces
    const surfaces = {
      skill: securityAuditSkill.template,
      template: SECURITY_AUDIT_TEMPLATE,
      sentinel: sentinelSystem,
    }

    //#when checked for canonical artifact paths
    //#then every surface names .matrixx/audits/<run-N>/ findings.json coverage-ledger.json report.md
    for (const [name, text] of Object.entries(surfaces)) {
      for (const artifact of canonicalArtifacts) {
        expect(text, `${name} missing ${artifact}`).toContain(artifact)
      }
      expect(text, `${name} still mentions run-metadata.json`).not.toContain("run-metadata.json")
    }
  })
})

describe("security severity ladder", () => {
  test("SeveritySchema is the 5-level ladder and security-core matches it", () => {
    //#given the schema source of truth
    const ladder = ["critical", "high", "medium", "low", "informational"]

    //#when compared with schema options and skill guidance
    //#then options and wording match the full ladder including informational
    expect(SeveritySchema.options).toEqual(ladder)
    const core = securityCoreSkill.template
    expect(core).toContain("`critical` | `high` | `medium` | `low` | `informational`")
    expect(core).toContain("SeveritySchema")
    expect(securityCoreSkill.description).toContain("informational")
    expect(securityCoreSkill.description).not.toContain("(Critical/High/Medium/Low)")
    expect(sentinelSystem).toContain("`critical` | `high` | `medium` | `low` | `informational`")
  })
})

describe("DAST scope (RUL-4)", () => {
  test("audit skill, template, and sentinel never invoke security-dast and do no live probing", () => {
    //#given the audit surfaces
    const surfaces = {
      skill: securityAuditSkill.template,
      template: SECURITY_AUDIT_TEMPLATE,
      sentinel: sentinelSystem,
    }

    //#when checked for DAST boundary rules
    //#then each states no live network probing, never invokes security-dast, and explicit-only direct use
    for (const [name, text] of Object.entries(surfaces)) {
      expect(text, `${name} lacks no-live-probing rule`).toMatch(/no live network probing/i)
      expect(text, `${name} lacks never-invokes rule`).toMatch(/never\s+invokes\s+`security-dast`/i)
      expect(text, `${name} lacks explicit-only rule`).toMatch(/explicitly invokes[\s\S]*`security-dast` skill directly/i)
      expect(text, `${name} invokes security-dast as an audit step`).not.toMatch(/security-dast\s*\(/)
    }
  })

  test("security-dast keeps its live guidance with an explicit-only note", () => {
    //#given the security-dast skill
    const template = securityDastSkill.template

    //#when checked
    //#then live ZAP/Nuclei guidance remains and the explicit-only boundary is noted
    expect(template).toContain("zap-cli")
    expect(template).toContain("nuclei")
    expect(template).toMatch(/explicit-only/i)
    expect(template).toMatch(/never\s+invokes\s+`security-dast`/i)
  })
})

describe("security-secrets history purge guard", () => {
  test("remediation warns against automatic shared-history rewrite without approval", () => {
    //#given the remediation playbook
    const template = securitySecretsSkill.template

    //#when checked for the history purge step
    //#then it warns, requires human approval, and prefers filter-repo/BFG over bare filter-branch
    expect(template).toContain("never auto-rewrite shared git history")
    expect(template).toContain("explicit human approval")
    expect(template).toContain("rotate the credential first")
    expect(template).toContain("git filter-repo")
    expect(template).toContain("BFG Repo-Cleaner")
    expect(template).not.toContain("git filter-branch")
    expect(template).toContain("Rotate Compromised Credentials")
  })
})

describe("security-audit schemas remain compatible", () => {
  test("FindingSchema and LedgerSchema shapes are unchanged", () => {
    //#given valid finding and ledger fixtures
    const finding = {
      fingerprint: "auth/sql-injection@src/db.ts:42",
      status: "confirmed",
      title: "SQL injection in login",
      description: "unsanitized input reaches query",
      severity: "informational",
      cwe: "CWE-89",
      location: { path: "src/db.ts", lines: [42] },
      evidence: {
        root_cause: "unsanitized input flows to query sink",
        execution: "send payload X as user Y, observe Z",
        remediation: "parameterize query at src/db.ts",
      },
    }
    const ledger = {
      units: [{ coverage_id: "surface/auth", status: "covered" }],
      status: "complete",
    }

    //#when validated against the SoT schemas
    //#then both shapes still parse
    expect(FindingSchema.safeParse(finding).success).toBe(true)
    expect(LedgerSchema.safeParse(ledger).success).toBe(true)
  })
})
