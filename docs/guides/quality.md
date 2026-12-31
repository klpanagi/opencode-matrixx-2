# Quality: BDD Pipeline & TDD Discipline

> **Audience:** User

Matrixx ships two complementary quality workflows. The BDD pipeline (Part A) turns a Gherkin `.feature` file into a contract, then into tests, frontend components, and backend services. TDD discipline (Part B) governs how any code gets written: test first, then code, then refactor.

| Workflow | Starts from | Produces | Use when |
|---|---|---|---|
| BDD pipeline (Part A) | A `.feature` file | Contract JSON → tests → frontend → backend | A new feature with describable behavior |
| TDD discipline (Part B) | Any task | Failing test → implementation → refactor | Any code change where regression matters |

Both run under the same execution discipline: Oracle plans, workers implement, and evidence is required before a task counts as done.

---

## Process Ladder and Modes

Every workflow runs on the same 7-stage process ladder (`PROCESS_STAGES` in `src/features/process-contract/constants.ts`):

`intake → plan → execute → verify → review → secure → ship`

A process mode selects the stages that apply and declares its entry and exit artifacts (`MODE_REGISTRY` in `src/features/process-contract/registry.ts`; 11 modes):

| Mode | Stages | Entry | Exit |
|---|---|---|---|
| `full` | all 7: intake → plan → execute → verify → review → secure → ship | request | PR to dev + verdict + evidence |
| `small-change` | intake → execute → verify → ship | request | PR to dev |
| `bug-fix` | intake → plan → execute → verify → review → ship | bug report/reproducer | PR to dev |
| `bug-hunt` | intake → plan → execute → verify → review → ship | hunt scope | findings report |
| `refactor` | intake → plan → execute → verify → review → ship | refactor target | PR to dev |
| `bdd` | intake → plan → execute → verify → review → ship | BDD contract | PR to dev |
| `security-audit` | intake → plan → execute → verify → secure → ship | audit scope | sentinel report `.matrixx/audits/<run-N>/` |
| `quality-audit` | intake → verify → ship | audit scope | advisory quality report |
| `research` | intake → plan → execute → verify → ship | research question | research report |
| `redpill` | all 7: intake → plan → execute → verify → review → secure → ship | request | PR + overlay state |
| `matrix-loop` | all 7: intake → plan → execute → verify → review → secure → ship | plan | loop verdict + PR |

The shared definition of done is `bun run test` plus clean `lsp_diagnostics` (0 errors), resolved from `process.definition_of_done` in `src/config/schema/process.ts`. `process.definition_of_done.commands` must be non-empty: an empty array is rejected by the schema, and the default is `["bun run test"]`. Strict planning gates (`process.strict_gates.seraph` and `process.strict_gates.smith`) default to `true`.

---

## Part A: The BDD Pipeline

The BDD pipeline is a first-class Matrixx feature, native to the plugin stack. Given one or more `.feature` files it produces, without a human in the loop:

- **Contract JSON**: a structured, schema-validated representation of the feature
- **Tests**: Cucumber step definitions plus page objects
- **Frontend**: React components derived from UI annotations
- **Backend**: typed API services with Zod validation
- **ANALYSIS.md**: a per-feature report of what was generated and what is missing

Deterministic tools do the parsing. Skills injected into pipeline subagents do the generation. Nothing in the pipeline is a Python script or a legacy import; it is pure TypeScript end to end.

### Architecture

```
.feature file (pure Gherkin)
    │
    ▼  deterministic tools (no LLM)
bdd_parse_gherkin      → GherkinDocument AST (@cucumber/gherkin)
bdd_create_contract    → Contract JSON (Zod v4 schema), annotations empty
bdd_validate_contract  → schema check
    │
    ▼  enrichment + generation (LLM)
bdd-contract skill     → infers api/ui/state/assumptions annotations
bdd_pipeline_run       → 3 parallel subagents (tests, frontend, backend)
    │
    ▼
Contract JSON · tests · components · Zod services · ANALYSIS.md
```

Two design rules matter for daily use:

1. **Deterministic tools first, agents second.** Parsing and validation are repeatable; only enrichment and code generation involve a model.
2. **The `.feature` file stays 100% pure Gherkin.** Annotations are never written as comments in the feature file. The `bdd-contract` skill infers them from the feature content and writes them into the Contract JSON.

### Command, tools, and skills

One slash command and four deterministic tools. Tool registration is gated by `tool_gating.bdd_tools` in `matrixx.jsonc`: leave it unset and the tools register automatically when a `.feature` file exists under the working directory; set it to `true` or `false` to force the outcome.

| Surface | Name | Purpose |
|---|---|---|
| Command | `/bdd-pipeline <feature-path\|dir\|glob> --out <dir> [--force]` | Full pipeline in one call; delegates to `bdd_pipeline_run` |
| Tool | `bdd_parse_gherkin` | Parse a `.feature` file into a deterministic AST |
| Tool | `bdd_create_contract` | Turn the AST into a Contract JSON next to the source file |
| Tool | `bdd_validate_contract` | Validate a Contract JSON against the schema |
| Tool | `bdd_pipeline_run` | Run parse → contract → 3 parallel subagents → file gate → ANALYSIS.md |

Four skills (`bdd-contract`, `bdd-tests`, `bdd-frontend`, `bdd-backend`) are injected into the subagents the pipeline spawns. They are skills, not slash commands. `bdd-tests`, `bdd-frontend`, and `bdd-backend` run under Morpheus (Sati remains a valid target for the React side).

### The Contract JSON

The contract is versioned (`schemaVersion: 1`) and validated by Zod. Key fields:

| Field | Type | Required | Notes |
|---|---|---|---|
| `schemaVersion` | `1` (literal) | yes | Forward compatibility |
| `generatedAt` | ISO 8601 datetime | yes | When the contract was generated |
| `sourceFile` | path | yes | The original `.feature` file |
| `feature` | object | yes | Name, description, tags, feature-level annotations |
| `scenarios` | array | yes | Scenarios with steps, tags, optional examples |
| `background` | object | no | Shared Gherkin `Background:` steps |
| `rules` | array | no | Gherkin 6+ `Rule:` blocks |
| `annotations` | object | yes | `api`, `ui`, `state`, `assumptions` |

Annotations are LLM-inferred, never hand-written into the feature file:

| Annotation | Inferred from |
|---|---|
| `api[].method` + `path` | HTTP verbs and URL paths in step text |
| `ui[].component` | Page, screen, form, and button patterns in step text |
| `state[].key` | Form fields, session/auth/cart state references |
| `assumptions[]` | Implicit preconditions and business rules in descriptions |

### Usage

The pipeline accepts a single file, a directory, or a glob:

```bash
# Full pipeline on one feature
/bdd-pipeline features/auth/login.feature --out ./generated

# Every feature in a directory
/bdd-pipeline features/auth --out ./generated

# Overwrite existing artifacts
/bdd-pipeline features/auth/login.feature --out ./generated --force
```

Individual tool steps, when you want control over enrichment:

```bash
bdd_create_contract({ featurePath: "features/auth/login.feature", force: false })
# enrich annotations with the bdd-contract skill, then:
bdd_validate_contract({ contractPath: "features/auth/login.feature.contract.json" })
# tests/frontend/backend run as pipeline subagents, each with its bdd-* skill
```

Do not chain the stages by hand. `/bdd-pipeline` delegates to `bdd_pipeline_run`, which returns `{ success, count, passed, failed, results[] }`. Each result carries `status`, per-stage `tests_passed` / `tests_failed`, `filesCreated`, `missingOutputs`, and `error`. PASS means every stage completed and the file-existence gate found no missing outputs.

### Worked example: from feature to artifacts

Save this feature file:

```gherkin
Feature: User Login
  As a registered user
  I want to log in with my credentials
  So that I can access my account dashboard

  Scenario: Successful login with valid credentials
    Given the user is on the login page
    When the user enters "alice@example.com" as the email
    And the user enters "securePass123" as the password
    Then the user should be redirected to the dashboard
    And a welcome message should be displayed
```

Run:

```bash
/bdd-pipeline demos/bdd/login/1001_username_password.feature --out ./generated
```

Step 1 produces `login.feature.contract.json` next to the feature. After enrichment it contains scenario steps plus inferred annotations:

```jsonc
// login.feature.contract.json (abridged)
{
  "schemaVersion": 1,
  "generatedAt": "2026-07-06T09:00:00.000Z",
  "sourceFile": "demos/bdd/login/1001_username_password.feature",
  "feature": { "name": "User Login", "annotations": {} },
  "scenarios": [
    {
      "name": "Successful login with valid credentials",
      "steps": [
        { "keyword": "Given", "text": "the user is on the login page" },
        { "keyword": "When", "text": "the user enters \"alice@example.com\" as the email" }
        // ...
      ]
    }
  ],
  "annotations": {
    "api": [{ "method": "POST", "path": "/api/v1/auth/login" }],
    "ui": [{ "key": "form", "value": "login-form-component" }],
    "state": [{ "name": "session", "value": "new-session-init" }]
  }
}
```

The three subagents then generate, from the same contract:

```typescript
// generated/tests/login.steps.ts (abridged)
import { Given, When, Then } from "@cucumber/cucumber";
import { LoginPage } from "./login.page";

Given("the user is on the login page", async () => {
  await new LoginPage().navigate();
});

When("the user enters {string} as the email", async (email: string) => {
  await page.enterEmail(email);
});
```

```tsx
// generated/components/Login.tsx (abridged)
export function Login({ onLogin }: LoginProps) {
  return (
    <div data-testid="login-form-component">
      <form onSubmit={...}>
        <input data-testid="email-input" type="email" />
        <button data-testid="login-submit-button" type="submit">Log In</button>
      </form>
    </div>
  );
}
```

```typescript
// generated/backend/auth.ts (abridged)
import { z } from "zod";

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
});

export async function login(data: z.infer<typeof LoginRequestSchema>) {
  const response = await fetch("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify(LoginRequestSchema.parse(data)),
  });
  return LoginResponseSchema.parse(await response.json());
}
```

`ANALYSIS.md` lands in the per-feature output directory, alongside the `filesCreated` list and any `missingOutputs` from the file gate.

### Agent-Executed QA Scenarios

Every task that changes behaviour carries at least one agent-executed QA scenario: a happy path and at least one negative failure case. The scenario names the exact tool, preconditions, real selectors and data, failure indicators, and the evidence path. Oracle puts this section in each plan task; `plan_create` appends the mandatory trailer.

````markdown
Scenario: Successful login redirects to dashboard
  Tool: Playwright (playwright skill)
  Preconditions: Dev server running on localhost:3000
  Steps:
    1. Navigate to: http://localhost:3000/login
    2. Fill: input[name="email"] -> "test@example.com"
    3. Click: button[type="submit"]
    4. Wait for: navigation to /dashboard
    5. Assert: h1 text contains "Welcome back"
  Expected Result: Dashboard loads with welcome message
````

Treat scenario output like test output: paste the command and the observed result. A scenario that was not run is not evidence.

### Verification after a run

BDD output is verified with the shared definition-of-done gate (default command `bun run test`, the same source as `quality-gate` and `/quality-audit`) plus `lsp_diagnostics` clean (0 errors):

```bash
npx cucumber-js        # run the generated E2E tests
bun run test           # shared definition-of-done gate (default)
bun run typecheck      # typecheck generated code
bun run lint           # lint generated code
```

`@cucumber/gherkin` ships with the plugin. `@cucumber/cucumber` and `@playwright/test` are installed per project; Matrixx never auto-installs test runners.

**Repo law and test placement.** Generated demo projects never run git commands — the pipeline runner owns version control for demos. Matrixx repository contributions branch from `dev`, open a PR targeting `dev` (never `master`), and merge with a merge commit only (squash merge is disabled and forbidden); never `--no-verify`, never force-push. The pipeline performs no git automation itself. Co-located `*.test.ts(x)` files are for generated demo projects only; Matrixx repo tests live under `tests/` mirroring `src/`, and `src/**/*.test.ts(x)` is never discovered by CI.

### Where things live

```
src/
├── features/bdd/                 # Contract schema (schema.ts) + types
├── tools/bdd-parse-gherkin/      # bdd_parse_gherkin
├── tools/bdd-create-contract/    # bdd_create_contract (+ annotation parsing)
├── tools/bdd-validate-contract/  # bdd_validate_contract
├── tools/bdd-pipeline/           # bdd_pipeline_run (pipeline-runner, subagent-runner,
│                                 #   feature-resolver, analysis-report)
├── skills/builtin/bdd/           # bdd-contract, bdd-tests, bdd-frontend, bdd-backend
└── features/builtin-commands/templates/bdd-pipeline.ts   # /bdd-pipeline
```

Real demo features live under `demos/bdd/` (login, recovery, session, registration, welcome). Each demo dir can carry `bdd.config.json`, `cucumber.cjs`, generated `*.contract.json` files, and pipeline outputs (`ANALYSIS.md`, `backend/`, `components/`, `tests/`, `reports/`). Run per-demo tests with the `run-tests.sh` inside each demo dir.

---

## Part B: TDD Discipline

TDD in Matrixx operates at two layers:

| Layer | Owner | Responsibility |
|---|---|---|
| Planning | Oracle | Decides what to test, when, and why; bakes the TDD cycle (`RED → GREEN → SURFACE → REFACTOR → REGRESSION`) into every work-plan task |
| Enforcement | `tdd-enforcer` skill | Ensures the executing agent actually follows the cycle at runtime |

### The config gate

`tdd_enforcer` is **enabled by default (fail-closed)**. Schema: `src/config/schema/tdd-enforcer.ts`. Only an explicit opt-out turns it off:

```jsonc
// matrixx.jsonc: default is enabled; add this only to opt out
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",
  "tdd_enforcer": {
    "enabled": false
  }
}
```

Gate behavior:

| Concern | Detail |
|---|---|
| Where the gate lives | `src/plugin/tool/skill-context.ts` and `src/plugin/handlers/agent-config-handler.ts` add `tdd-enforcer` to `disabledSkills` only on explicit `enabled: false` |
| The canonical banner | `TDD_TEST_FIRST_APPEND` in `src/shared/subagent/delegation-constants.ts` ("NO IMPLEMENTATION WITHOUT A FAILING TEST FIRST") is shared by the enforcement payload and the skill |
| Software-scope delegation | `src/plugin/tool/subagent-policy/enforcement.ts` prepends the software-dev payload (which carries the test-first rule) to code-writing `mouse-*` prompts |
| When opted out | Oracle still includes TDD instructions in plans (the template is static), and the TDD cycle (`RED → GREEN → SURFACE → REFACTOR → REGRESSION`) stays enforced via the prompt banner and the Morpheus completion gate. Opting out does not exempt code-writing delegations |

### The TDD cycle: RED → GREEN → SURFACE → REFACTOR → REGRESSION

The canonical TDD vocabulary (`tdd-enforcer` is its single owner) is `RED → GREEN → SURFACE → REFACTOR → REGRESSION`. `RED-GREEN-REFACTOR` is a legacy alias for the RED, GREEN, and REFACTOR stages.

The prime directive of the `tdd-enforcer` skill: no implementation without a failing test first.

| Stage | Meaning |
|---|---|
| RED | Write the failing test first and run it; it MUST fail for the right reason |
| GREEN | Write the minimum code that makes the test pass — no more |
| SURFACE | Strengthen the test to assert the real behavior and edge cases, and confirm the spec is what you meant |
| REFACTOR | Clean up the code with the tests green throughout |
| REGRESSION | Re-run the full suite (`bun run test`) and verify nothing else broke |

| Situation | Required first action |
|---|---|
| Bug fix | Write a test that reproduces the bug |
| New feature | Write failing tests for each acceptance criterion |
| New function/class | Write the test file before the source file |
| Refactor | Verify coverage exists; write tests if missing, then refactor |
| Any code change | Ask "do I have a failing test?" If no, stop |

Self-check gates between phases:

- Before GREEN: does the test fail with the expected error, not a compile error?
- Before SURFACE: does the minimum code make the test pass?
- Before REFACTOR: does `bun test` pass with 0 failures?
- Before REGRESSION: does `bun run test` pass with 0 failures across the full suite?
- Before marking done: 0 failures, and tests exist for every change made?

### Test conventions

| Convention | Rule |
|---|---|
| File placement | `src/foo/bar.ts` → `tests/foo/bar.test.ts`. Never write `*.test.ts` under `src/`: CI discovers tests with `find tests script -name '*.test.ts'`, so co-located tests never run |
| File header | `/// <reference types="bun-types" />` then `import { describe, test, expect } from "bun:test"` |
| BDD markers | `//#given` / `//#when` / `//#then` in every test case |
| Runner | `bun test <file>` for the loop, `bun run test` for the full CI gate |

### The software-dev pipeline

The `software-dev` skill coordinates the 6-phase pipeline:

| Phase | Role | Exit criteria |
|---|---|---|
| 1. PLAN | Oracle (architect) | Approach defined, files listed |
| 2. BUILD | Developer | Code written, tests pass (TDD) |
| 3. VERIFY | Quality evaluator | Lint/typecheck/test/build pass |
| 4. REVIEW | 6-agent parallel review | All reviewers PASS |
| 5. SECURE | Sentinel | No CRITICAL/HIGH findings |
| 6. SHIP | Developer | Commits + PR created |

Task-size rules decide which phases run:

- Small (1 to 2 files): BUILD → VERIFY → SHIP only
- Medium (3 to 10 files): PLAN → BUILD → VERIFY → REVIEW → SHIP
- Large (10+ files): all 6 phases
- Security-related work at any size: always include SECURE

BUILD runs worktree-first (`worktree_create` + `session_move`) with a CLI fallback. A failing phase means stop, fix, and re-run that phase; never proceed after a failure.

### The 6-agent review

The `review-work` skill orchestrates six parallel reviewers once, final-only, after the verify phase (all tasks complete). There is no per-task review gate. All six must pass for the review to pass:

| # | Reviewer | Agent | Role |
|---|---|---|---|
| 1 | Goal Verifier | merovingian | Did we build what was asked? |
| 2 | QA Executor | mouse-the-one | Does it actually work? |
| 3 | Code Reviewer | merovingian | Is the code well-written? |
| 4 | Security Auditor | sentinel | Is it secure? |
| 5 | Context Miner | mouse-the-one | Did we miss any context? |
| 6 | AI Slop Detector | mouse-the-one | Remove AI-generated code smells |

### quality-gate

The `quality-gate` skill is the mandatory verification policy after any code change: identify changed files (`git diff --name-only`), run the full CI suite (`bun run test`: lint, typecheck, isolated tests, build), and read the output before reporting done. The `quality-gate` hook, by contrast, is a pure non-blocking check that performs no verification itself; formatting belongs to OpenCode's native formatter pipeline. Verification is your job, backed by the skill.

### /quality-audit

One command sits on top of the gate:

| Command | What it does |
|---|---|
| `/quality-audit [--scope=file\|module\|project] [--target=<path>]` | Read-only, graded report. Runs the shared definition-of-done gate (default `bun run test`), typecheck, lint, the silent-failure scanner, conditional domain validators, and requires `lsp_diagnostics` clean (0 errors); computes a deterministic grade (A to F) from tool exit codes only. Advisory: it never gates CI or fails a build. Writes `.matrixx/quality/<scope>-<timestamp>.md` plus a `.json` sidecar |

The command forbids plan mutation, staging, and network access, and treats low grades as advisory rather than blocking.

### Worked TDD example

Add a slug helper, test first.

1. Write the failing test (RED):

```typescript
/// <reference types="bun-types" />
import { describe, test, expect } from "bun:test";
import { slugify } from "../../../src/shared/greeting/slug";

test("slugify lowercases and joins words with dashes", () => {
  //#given
  const title = "Hello Matrixx World";

  //#when
  const result = slugify(title);

  //#then
  expect(result).toBe("hello-matrixx-world");
});
```

2. Run it and watch it fail for the right reason (a missing module, not a syntax error):

```bash
bun test tests/shared/greeting/slug.test.ts
# error: Cannot find module '../../../src/shared/greeting/slug'
# RED confirmed: the test ran and failed because the implementation is missing
```

3. Write the minimum implementation (GREEN), then run again:

```typescript
// src/shared/greeting/slug.ts
export function slugify(title: string): string {
  return title.toLowerCase().trim().replace(/\s+/g, "-");
}
```

```bash
bun test tests/shared/greeting/slug.test.ts
# 1 passed, 0 failed
# GREEN confirmed
```

4. **SURFACE** the test (add any missing edge cases), **REFACTOR** if needed while tests stay green, then run **REGRESSION** (the full suite):

```bash
bun run test         # REGRESSION: full CI: lint + typecheck + isolated tests + build
```

Report the evidence, not just a claim:

```
✅ bun test: 1 test passed, 0 failed
✅ bun run test: full CI passed
✅ RED: bun test failed before implementation (excerpt above), passes after
```

If any verification fails: stop, fix the code (never the test), re-run everything, and report done only when all commands pass.

### Evidence requirements

For any task writing or editing `*.ts`, `*.tsx`, `*.js`, or `*.jsx`, and for every `agent="mouse-source"` delegation (docs-only and exploration work are exempt), a task is not complete without:

```bash
bun test              # X tests passed, 0 failed
bun run typecheck     # exit code 0, no errors
```

Plus RED-first proof: the failing-test excerpt from before implementation and the passing excerpt from after. Tests-after is never acceptable for software-scope tasks.

### Anti-patterns

| Anti-pattern | Correct action |
|---|---|
| Write implementation, then tests | Write the failing test first |
| Delete or skip a failing test | Fix the code to make it pass |
| Empty test bodies | Write real assertions |
| Mock everything | Use real dependencies where feasible |
| Happy-path tests only | Add error and edge-case tests |
| Run `bun test` once at the end | Run after each GREEN step |
| Separate test commit from implementation commit | Same commit always |
| Claim done with red tests | Stop, fix, re-run all verification |

---

## Related

- [Debugging](debugging.md): when tests fail and you need to find out why
- [Commands reference](../reference/commands.md): `/bdd-pipeline`, `/quality-audit` argument details
- [Agents reference](../reference/agents.md): Oracle, Morpheus, Sati, and the `sentinel` security agent
- [Configuration reference](../reference/configuration.md): `tdd_enforcer`, `softwareDevEnforcement`, and `tool_gating.bdd_tools` keys
