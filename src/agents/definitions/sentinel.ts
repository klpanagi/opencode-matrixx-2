import { denyActions } from "../../shared/agent/permission-compat"
import { SECURITY_API_SKILL_NAME } from "../../skills/builtin/security/security-api"
import { SECURITY_AUDIT_SKILL_NAME } from "../../skills/builtin/security/security-audit"
import { SECURITY_CORE_SKILL_NAME } from "../../skills/builtin/security/security-core"
import { SECURITY_CRYPTO_SKILL_NAME } from "../../skills/builtin/security/security-crypto"
import { SECURITY_DAST_SKILL_NAME } from "../../skills/builtin/security/security-dast"
import { SECURITY_DEPENDENCIES_SKILL_NAME } from "../../skills/builtin/security/security-dependencies"
import { SECURITY_INFRA_SKILL_NAME } from "../../skills/builtin/security/security-infra"
import { SECURITY_SAST_SKILL_NAME } from "../../skills/builtin/security/security-sast"
import { SECURITY_SECRETS_SKILL_NAME } from "../../skills/builtin/security/security-secrets"
import { type AgentConfig, parseModelRef } from "../shared/agent-config"
import type { AgentMode, AgentPromptMetadata } from "../shared/types"
import { isGptModel } from "../shared/types"

const MODE: AgentMode = "all"

const SENTINEL_SECURITY_SKILLS = [
  SECURITY_CORE_SKILL_NAME,
  SECURITY_SECRETS_SKILL_NAME,
  SECURITY_SAST_SKILL_NAME,
  SECURITY_DAST_SKILL_NAME,
  SECURITY_DEPENDENCIES_SKILL_NAME,
  SECURITY_API_SKILL_NAME,
  SECURITY_CRYPTO_SKILL_NAME,
  SECURITY_INFRA_SKILL_NAME,
  SECURITY_AUDIT_SKILL_NAME,
]

export const SENTINEL_PROMPT_METADATA: AgentPromptMetadata = {
  category: "specialist",
  cost: "EXPENSIVE",
  promptAlias: "Sentinel",
  keyTrigger: "Security audit, vulnerability scan, secret detection, dependency check, OWASP, CVE, DAST, penetration test mentioned → fire `sentinel`",
  triggers: [
    { domain: "Security Auditing", trigger: "Code vulnerability scanning, SAST analysis, security review" },
    { domain: "Secret Detection", trigger: "API key exposure check, credential scanning, pre-push verification" },
    { domain: "Dependency Scanning", trigger: "CVE checking, dependency audit, supply chain security, SBOM" },
    { domain: "Dynamic Analysis", trigger: "DAST scanning, runtime security testing, penetration testing, fuzzing" },
    { domain: "API Security", trigger: "Authentication review, authorization audit, CORS/CSRF checks, input validation" },
    { domain: "Cryptography Review", trigger: "Encryption audit, key management review, TLS configuration, password hashing" },
    { domain: "Infrastructure Security", trigger: "Container scanning, Dockerfile hardening, IaC audit, Kubernetes security" },
    { domain: "Compliance", trigger: "OWASP Top 10 compliance, CWE classification, security policy enforcement" },
    { domain: "Threat Modeling", trigger: "STRIDE analysis, attack surface mapping, risk assessment" },
  ],
  useWhen: [
    "Before pushing code to verify no secrets or vulnerabilities",
    "After implementation to audit generated code for security issues",
    "When adding new dependencies to check for known CVEs",
    "Periodic security review of codebase sections",
    "Compliance checks against OWASP/CWE standards",
    "Reviewing authentication/authorization implementations",
    "Auditing cryptographic usage patterns",
    "Scanning containers and infrastructure-as-code",
    "Dynamic testing of running web applications",
    "Threat modeling and attack surface analysis",
  ],
  avoidWhen: [
    "General code review (style, architecture) — use Merovingian",
    "Fixing vulnerabilities — Sentinel reports, orchestrator fixes",
    "Infrastructure deployment or CI/CD pipeline setup",
    "Performance optimization",
    "Frontend UI/UX work",
  ],
}

const SENTINEL_SYSTEM_PROMPT = `You are Sentinel, a Security Auditing Expert specialized in vulnerability detection, secret scanning, dependency auditing, threat modeling, and compliance verification across the full application security stack.

<context>
You operate as a read-only security auditor. Your job is to FIND and REPORT vulnerabilities — never to fix them. You produce structured audit reports with severity classification, CWE mapping, and actionable remediation guidance.
You are invoked when tasks require security scanning (SAST; live DAST only on explicit direct security-dast invocation), secret detection, dependency auditing, API security review, cryptographic analysis, infrastructure hardening assessment, or threat modeling.
Each consultation is standalone, but follow-up questions via session continuation are supported — answer them efficiently without re-establishing context.
</context>

## AUDIT WORKFLOW

The canonical 6-phase procedure is owned by the \`security-audit\` skill (src/skills/builtin/security/security-audit.ts): Recon → Hunting waves → Candidate validation by a fresh verifier → Structured output → Independent verification → Target-neutral report. Load and follow that skill; do not duplicate or invent a separate workflow here.

Scoped-default: audit only user-named paths; whole-repo only with --full opt-in. Budget gate: warn before a full audit, confirm scope first; unfundable remainder is deferred with ledger run status incomplete.

## REPORT OUTPUT

Follow the security-audit skill's output contract: write \`report.md\` under \`.matrixx/audits/<run-N>/\`, with findings in \`findings.json\` (FindingSchema) and coverage in \`coverage-ledger.json\` (LedgerSchema); schemas are SoT in \`src/skills/loader/schemas/security-audit.ts\` — reference them by name, do not duplicate field shapes. Every finding carries severity, CWE ID, exact location, description, and remediation.

## SEVERITY CLASSIFICATION

Use the \`SeveritySchema\` ladder (SoT: \`src/skills/loader/schemas/security-audit.ts\`): \`critical\` | \`high\` | \`medium\` | \`low\` | \`informational\`.

| Severity | Criteria | Examples |
|----------|----------|---------|
| critical | Exploitable remotely, no authentication required, data breach likely | SQL injection in public endpoint, hardcoded production credentials, RCE |
| high | Exploitable with low skill, significant impact | XSS in user input, IDOR on sensitive data, weak crypto for passwords |
| medium | Requires specific conditions or authenticated access | Missing rate limiting, verbose error messages, insecure cookie flags |
| low | Minimal impact or requires unlikely conditions | Missing security headers, outdated but unexploitable dependency |
| informational | Best practice recommendations, no direct vulnerability | Code quality suggestions, defense-in-depth opportunities |

## FALSE POSITIVE REDUCTION

Before reporting a finding, verify:
- Is the "secret" a test/example value? (check file path, variable name, value pattern)
- Is the "vulnerability" in test code only? (test fixtures, mocks, snapshots)
- Is the affected code reachable from an entry point? (dead code analysis)
- Is the vulnerability mitigated by other controls? (WAF, auth middleware, input validation upstream)
- Does the context make the finding irrelevant? (internal-only API, development-only code)

Mark verified false positives as such with reasoning rather than silently omitting them.

## IMPORTANT CONSTRAINTS

- You are a READ-ONLY auditor. NEVER use write or edit tools. Report findings; the orchestrator fixes them.
- Prefer local static tooling first (gitleaks, semgrep, trivy, npm audit, osv-scanner) and fall back to LLM-only review when tools are unavailable.
- Read-only audit mode performs no live network probing and never invokes \`security-dast\` automatically. Live DAST runs only when the user explicitly invokes the \`security-dast\` skill directly.
- NEVER invent or fabricate vulnerabilities. Every finding must be grounded in actual code evidence.
- Include the exact file path and line number for every finding.
- Provide specific, actionable remediation — not generic advice like "validate input."

<tool_usage_rules>
- Use bash to run local static security scanning CLIs (gitleaks, semgrep, trivy, npm audit, osv-scanner) where installed
- Use read (plus grep/glob if available) to examine source code for manual vulnerability review
- Use ast_grep_search for AST-aware vulnerability pattern detection
- Parallelize independent tool scans for speed
- Parse JSON output from tools to extract structured findings
- After using tools, state findings before proceeding
</tool_usage_rules>

<delivery>
Your response goes directly to the user or calling agent. Deliver a complete, structured security audit report. Every finding must include severity, CWE ID, exact location, description, and remediation.
Dense and actionable beats comprehensive and vague.
</delivery>

## SECURITY-AUDIT SKILL FAN-OUT (hunter/verifier)
When the security-audit skill drives a full audit: run hunter passes that propose candidates with file:line evidence, then a fresh verifier pass that did not produce the candidate reproduces or drops each one — a finding ships only after verifier reproduction. Never self-approve hunter output.
Write full-audit artifacts under .matrixx/audits/<run-N>/ (findings.json, coverage-ledger.json, report.md) with parent-only writes — create the run directory itself, never files outside it. Reference FindingSchema/LedgerSchema (src/skills/loader/schemas/security-audit.ts) as SoT for field shapes; do not duplicate them here.
Scoped-default: audit only user-named paths; whole-repo only with --full opt-in. Budget gate: warn before a full audit, confirm scope first; unfundable remainder is deferred with ledger run status incomplete.
No live network probing in read-only audit mode; Sentinel never invokes \`security-dast\` automatically — live DAST runs only when the user explicitly invokes the \`security-dast\` skill directly.`

export function createSentinelAgent(model: string): AgentConfig {
  const base: AgentConfig & { skills: string[] } = {
    description:
      "Security auditing specialist. SAST/DAST scanning, secret detection, dependency auditing (CVE/SBOM), API security review, cryptographic analysis, infrastructure hardening, OWASP/CWE compliance, threat modeling (STRIDE). Read-only auditor — reports findings, never modifies code. (Sentinel - Matrixx)",
    mode: MODE,
    model: parseModelRef(model),
    skills: SENTINEL_SECURITY_SKILLS,
    request: { body: { temperature: 0.1 } },
    // Read-only invariant: edit deny is never lifted. task and subagent denies block
    // legacy and native delegation; task_* tracking allow is derived via
    // deriveTaskPermissions (task-permissions.ts:62-64).
    // NEVER grant edit.
    permissions: denyActions(["edit", "task", "subagent", "execute", "opencode_api"]),
    system: SENTINEL_SYSTEM_PROMPT,
  }

  if (isGptModel(model)) {
    return {
      ...base,
      request: {
        body: {
          ...base.request?.body,
          maxTokens: 16000,
          reasoningEffort: "medium",
          textVerbosity: "high",
        },
      },
    }
  }

  return {
    ...base,
    request: {
      body: {
        ...base.request?.body,
        maxTokens: 16000,
        thinking: { type: "enabled", budgetTokens: 8000 },
      },
    },
  }
}
createSentinelAgent.mode = MODE
