# Debugging: Bug Hunt & Bug Fix

> **Audience:** User

Two commands cover defects end to end. `/bug-hunt` is a read-only, evidence-graded hunt over a bounded target. `/bug-fix` is its write-capable sibling: it consumes a completed hunt run and attempts candidate patches, delivered as draft pull requests. Both share one doctrine: **evidence before patch**. A finding without deterministic evidence is a hypothesis, and a hypothesis never earns a diff.

This page summarizes both pipelines. The `bug-hunting` and `bug-fixing` skills own the stage exit criteria and tool matrices in full; the command templates (`src/features/builtin-commands/templates/bug-hunt.ts`, `bug-fix.ts`) are the executable source of truth for flags, exit codes, and safety rules.

## Why the doctrine exists

Finding bugs without a method is guesswork with extra steps. LLM-only detection is not reliable enough to stand alone: the PrimeVul study (Ding et al., ICSE 2025) measures roughly 3-5% F1 for code LLMs on realistic vulnerability detection once label noise is accounted for. So the LLM generates hypotheses and never certifies them. Every finding carries an evidence grade backed by a deterministic oracle: static analyzers, model checkers, fuzzers, sanitizers, compilers, and test runners.

The same humility governs patching. A patch that passes the test suite is evidence, not proof. In the automated-repair literature, only 7 of 181 hand-analyzed plausible patches were actually correct (Qi et al., ISSTA 2015), and the median GenProg patch that passed its whole training suite passed only 75% of an independent suite (Smith et al., ESEC/FSE 2015). The fix pipeline therefore refuses the vocabulary of success: it never says a bug is gone. It produces a claim, attaches the evidence the claim may carry, and leaves the merge decision to a human.

## When to use what

| Situation | Use |
|-----------|-----|
| Code looks wrong but nothing is failing yet; you want graded findings | `/bug-hunt` |
| A hunt run exists with E2/E3 findings you want patched | `/bug-fix <run-N>` |
| A known, already-failing behavior you are debugging interactively | `systematic-debugging` skill |
| Swallowed errors and silent catch blocks | `silent-failure-detection` skill (`silent_failure_scan` runs inside hunt stage S2) |
| A security-class (CWE-style) finding | `/security-audit` (both commands delegate, never patch) |
| Docs or code drifted out of date | `staleness_gap_check` tool, `staleness` checks |

The debugging vocabulary maps onto the canonical TDD vocabulary owned by `tdd-enforcer` (`RED → GREEN → SURFACE → REFACTOR → REGRESSION`): REPRODUCE → RED (a failing test before the fix), fix → GREEN (minimum code), cleanup → REFACTOR (tests stay green throughout), full suite → REGRESSION (nothing else broke), with SURFACE between GREEN and REFACTOR strengthening the test to assert real behavior and edge cases. The `systematic-debugging` skill follows this mapping.

---

## Part A: `/bug-hunt`

Read-only and advisory. It never patches code, never gates CI, and never reports a finding on its own authority. Every finding is graded E0-E3, and the grade is only as strong as the deterministic oracle behind it.

### Usage and flags

```
/bug-hunt [--scope=file|module|project] [--target=<path>] [--class=<odc-type|cwe-N|all>] [--depth=static|dynamic|deep] [--budget=N] [--verify=<run-N>]
```

The default scope is `file`, and only when `--target` names a file. Without a file target the command hard-errors, asks for a target, and exits `2` with nothing written. There is no implicit "audit everything" mode.

| Flag | Values | Default | Notes |
|------|--------|---------|-------|
| `--scope` | `file`, `module`, `project` | `file` | `module` scopes to the directory containing the target; `project` scopes to the full tree |
| `--target` | `<path>` | none | Required for `file` and `module` scope; must resolve inside the project root |
| `--class` | `<odc-type>`, `cwe-N`, `all` | `all` | ODC values: `function`, `interface`, `checking`, `assignment`, `timing`, `build-package`, `documentation`, `algorithms`, `other`. `cwe-N` is a filter; the finding stores the canonical `CWE-N` form |
| `--depth` | `static`, `dynamic`, `deep` | `static` | `dynamic` adds S5 sanitizers and fuzzing; `deep` adds S4 bounded verification. At `static`, stages needing a test runner are recorded as `blocked` |
| `--budget` | `N` | `20` | Maximum fully-evidenced findings; the rest is recorded as `deferred` and the run status becomes `incomplete` |
| `--verify` | `<run-N>` | none | Re-verifies a prior run through the S9 fresh-verifier pass; changed findings are revalidated |

### Exit codes

| Code | Meaning |
|:---:|---------|
| `0` | Clean: no confirmed findings |
| `1` | Findings: one or more confirmed findings |
| `2` | Invalid usage: bad flag value, missing or out-of-root target, unresolved `--verify` run id; nothing is written |

CI can read the exit code, but no pipeline should treat `1` as a build failure. The command is advisory.

### The 10 stages

The pipeline runs S0 through S9 in order. Each stage names the oracle that decides whether it passed, and a stage that cannot run its oracle records what was blocked rather than silently passing.

| Stage | Name | Purpose | Oracle |
|-------|------|---------|--------|
| S0 | Frame | Fix scope, target, budget, threat assumptions; seed the coverage ledger | Oracle agent inventory |
| S1 | Invariant mining | Mine what the code claims is always true | Source reading, AST queries |
| S2 | Static semantic analysis | Run deterministic analyzers over the target | clang-tidy, typecheck, taint, LSP diagnostics, ast-grep, `silent_failure_scan` |
| S3 | Contract & property synthesis | Turn invariants into checkable contracts and properties | Invariant ledger + property templates |
| S4 | Bounded verification | Prove or refute contracts within bounded depth | CBMC, KLEE, Kani (only at `--depth=deep`) |
| S5 | Directed fuzzing + sanitizers | Execute the target against contracts | AFL/libFuzzer, ASan/UBSan/MSan (`dynamic` and `deep`) |
| S6 | LLM hypothesis generation | Generate new refutation hypotheses from prior evidence | LLM, hypotheses only, never verdicts |
| S7 | Reduction & root cause | Shrink a failing input to a minimal reproducer | Delta debugging (ddmin) |
| S8 | Fault localization | Pin the fault to code locations | Program slicing, Tarantula/Ochiai spectra (trinity owns this) |
| S9 | Adversarial validation | Try to kill each finding before reporting | Re-execution, cross-checking, alternative oracles |

### Evidence ladder

| Grade | Name | Proof required | Severity policy |
|-------|------|----------------|-----------------|
| E3 | Proven | Deterministic proof: model-checker refutation with bounds stated, sanitizer-diagnosed memory/UB violation with a stack, or an exhaustive proof over the bounded domain | Optional |
| E2 | Reproduced | Minimized deterministic test or property stored under `.matrixx/bugs/<run-N>/reproducers/` that fails every run | Optional; reproducer required |
| E1 | Witnessed | Static invariant violation plus a concrete slice witness, but no reproducing execution | Optional; capped at medium |
| E0 | Candidate | Unverified hypothesis, typically from S6, with no oracle backing | Forbidden; status `needs_validation` required |

Rules that matter in practice:

- Severity is optional at E1/E2/E3, forbidden at E0, and capped at medium for E1. A flag without a reproduction is a lead, not a verdict.
- `reproducer` paths are relative to the run directory and start with `reproducers/`; `location.path` is project-relative with no `..` and no absolute prefix. The schema rejects anything else.
- A finding with no evidence at all is not a finding. It is a hypothesis, and hypotheses live in the S6 queue, not in the report.

### Target safety

Violating any of these is invalid usage (exit `2`, nothing written):

1. `--target` must resolve inside the project root.
2. Never read or copy secret material: skip `.env*`, `*.pem`, `*.key`, `id_*`, credential stores, and user-marked exclusions. Never print or persist secret values in any artifact field.
3. `--depth=dynamic` or `deep` builds and executes project code. Only the current checkout, under the user's trust, may be built or executed. For a third-party or untrusted target, S5 is `blocked` and recorded as such.

### Tool policy

The policy is **detect-and-degrade**: at S0 the run inventories which oracles exist, then degrades gracefully rather than silently skipping. A missing tool becomes a ledger unit with status `blocked` plus exactly one install hint. A language outside the skill's tool matrix is recorded as `out_of_scope`. A report that does not distinguish "checked and clean" from "not checked" is invalid. Blocked units never lower a finding's grade; they lower confidence in the coverage claim.

### Hunt artifacts

A run writes only under `.matrixx/bugs/<run-N>/` (run ids are allocated exclusively, never reused). `.matrixx/` is gitignored, so artifacts stay local and are never committed.

| Path | Contents |
|------|----------|
| `run-metadata.json` | Run id, timestamps, scope, target, flags, depth, budget, run status |
| `coverage-ledger.json` | Per-location status (`covered`, `blocked`, `deferred`, `out_of_scope`, `not_applicable`) and the oracle inventory |
| `findings.json` | Tiered findings with oracle, witness, root cause, remediation, and `cross_ref` pointers |
| `reproducers/` | Property tests and minimized reproducers (written at S3 and S7) |

### Boundaries

| Neighbor | It owns | What the hunt does |
|----------|---------|--------------------|
| `/security-audit` | Security vulnerability classes | Delegates entirely; records a `cross_ref`, never the finding itself. Mandatory for security-class candidates |
| `/bug-fix` | Candidate patches from a completed run | Consumes the run id afterward; never writes inside a hunt's ledger or reproducers |
| `/quality-audit` | Deterministic quality grading | Complementary: quality grades what is there, the hunt falsifies what it claims |
| `systematic-debugging` | A known, failing behavior | Different entry point: debugging starts from a failure, hunting starts from hypotheses |

---

## Part B: `/bug-fix`

Write-capable. It consumes an existing hunt run, attempts a candidate patch per eligible finding inside a separate git worktree, and delivers the result as a DRAFT pull request. It never merges. It never touches the run's own artifacts except the `fixes/` subtree it creates.

One sentence sits at the core: **a plausible patch is not a correct patch.** The gates measure how far a candidate sits from correct; they do not erase the gap.

### Usage and flags

```
/bug-fix <run-N> [--fix-budget=5] [--max-attempts=3] [--min-severity=medium] [--mutation] [--allow-exec] [--verify]
```

| Flag | Default | Rule |
|------|---------|------|
| `<run-N>` | required | Matches `run-[1-9][0-9]*`; the run directory must exist with `run-metadata.json`, else exit `2` |
| `--fix-budget` | `5` | Integer >= 1; maximum fixes attempted this invocation |
| `--max-attempts` | `3` | Integer 1..5; patch attempts per fix |
| `--min-severity` | `medium` | Findings below this rank are counted as skipped, not recorded |
| `--mutation` | off | Enables gate G5 (StrykerJS mutation testing on the touched files) |
| `--allow-exec` | required | Absent: `error: --allow-exec is required (this command executes reproducers)`, exit `2`, nothing written |
| `--verify` | off | Re-runs independent verification on existing plausible records; no new patch, commit, or draft PR |

### Exit codes

| Code | Meaning |
|:---:|---------|
| `0` | Nothing plausible: no plausible record produced (includes all-ineligible, all-unreproducible, and a successful `--verify`) |
| `1` | One or more plausible patches awaiting human review (draft PRs opened) |
| `2` | Invalid usage: bad or missing run id, missing `--allow-exec`, bad flag or value, absent run metadata; nothing written |
| `3` | All attempts rejected, the circuit breaker tripped, or `--verify` downgraded at least one record |

Precedence: `2` > `1` > `3` > `0`. The circuit breaker trips after 2 consecutive rejected fixes: the pipeline stops and writes the remaining eligible findings as `abandoned` with terminal reason `circuit breaker: 2 consecutive rejections`.

### Eligibility

Only findings the hunt actually proved are eligible. A patch attempt on an unverified hypothesis would be guesswork with a diff attached.

| Tier | Treatment |
|------|-----------|
| E3 (proven) | Eligible |
| E2 (reproduced) | Eligible |
| E1 (witnessed) | Refused: complete `abandoned` record with `ineligible.reason` (for example `ineligible: tier E1 (requires E2/E3)`), 0 attempts |
| E0 (candidate) | Refused the same way |
| Any tier with a `cross_ref` | Excluded: `excluded: cross_ref security finding`; the finding belongs to `/security-audit` |

Eligible findings are ordered by severity descending, tier descending, fingerprint ascending, then capped at `--fix-budget`.

### The F0-F6 pipeline

| Stage | Name | Purpose | Owner | Exit criterion |
|-------|------|---------|-------|----------------|
| F0 | Intake | Validate run id and flags; enforce `--allow-exec` | Top-level session | Flags valid, run readable; else exit `2` |
| F0b | Eligibility gate | Select E2/E3 findings, refuse the rest, order and cap | Top-level session | Every refusal recorded as a complete abandoned record |
| setup | Worktree & branch | One worktree per fix; branch `fix/bug-hunt-<run-N>-<fix-id>` from the run's base commit | Top-level session | Primary checkout never touched |
| F1 | Reproducer trust | Prove the reproducer fails deterministically on a pristine checkout | mouse-source | 3/3 runs exit non-zero with identical signatures, else `unreproducible` |
| F2 | Localize | Rank suspect files and lines | merovingian (read-only) | Suspect set recorded; advisory only |
| F3 | Patch | Edit inside the worktree only | mouse-source | At most 3 files, at most 60 changed lines, exactly one logical change; diff written to `patches/`, commit created, static checks green |
| F4 | Gates G1-G5 | Run the five gates | Top-level session | All required gates pass; G5 optional |
| F5 | Independent verification | Fresh verifier re-checks everything in a clean checkout | merovingian (fresh, read-only) | Verifier passes, else `rejected` |
| F6 | Record & report | Write the fix record last, open the draft PR, clean up | Top-level session | Record written atomically; worktree removed |

Stage notes worth remembering:

- F1 runs before any edit: 3 pristine runs, 120 s timeout each, 64 KiB output cap. Any exit 0 or signature divergence writes an `unreproducible` record and the fix stops.
- F3 is bounded on purpose. The diff is written before the commit exists, so a failed commit leaves a diff but no record, which counts as "not completed", never plausible.
- Commit messages name only the run and fingerprint (`candidate patch for <fingerprint>`). They never contain the words "fixed" or "correct", because the gates have not run when the commit is created.
- F6 writes the record last, via atomic temp-file-plus-rename. A crash at any earlier point leaves no plausible record behind.

### Gates G1-G5

| Gate | What it checks | Pass criterion |
|:---:|----------------|----------------|
| G1 | Test integrity | Every pre-existing `tests/**` path byte-identical (sha256 manifest at base, recomputed after the patch). The only permitted delta is exactly one new `tests/<mirrored-path>-regression.test.ts` that failed on the pristine checkout |
| G2 | Reproducer flip | 3/3 runs of the trusted reproducer exit 0 on the patched worktree |
| G3 | Full suite | The project's full test run is green and leaves `assets/`, `tests/`, and `bun.lock` unchanged |
| G4 | Coverage on changed lines | Coverage over the reproducer run proves every changed line in the touched files executes (hit count > 0) |
| G5 | Mutation testing (optional) | With `--mutation` only: StrykerJS on the touched files; score must not drop below baseline. Absent tool means `blocked` plus one install hint, never a silent skip |

All of G1-G4 must pass before independent verification runs. Gate results are `pass`, `fail`, `blocked`, or `skipped`; a `blocked` requires an install hint.

### Independent verification

F5 is a second opinion, not a formality. A fresh verifier instance, in a clean checkout at the fix commit, re-runs G2 (3/3 reproducer passes), spot-rehashes the G1 test manifest, and performs the overfit audit: reading the diff against the classic failure modes of automated repair (assertion constants copied from expected values, early returns keyed to the reproducer's inputs, skipped or weakened tests, try/catch swallowing, edits to test helpers or setup, files outside the suspect set). A failed verification flips the status to `rejected` with the failed check as the terminal reason.

`--verify` re-runs this stage on existing plausible records: throwaway worktree per fix commit, G2 and G4 re-run, fresh overfit audit, no new patch or PR. A failed re-verification marks the record rejected and closes its draft PR.

### Status vocabulary

Every fix record carries exactly one of four statuses. The pipeline never uses "fixed" or "correct" as statuses or claims.

| Status | Meaning |
|--------|---------|
| `plausible` | Passed G1-G4 and independent verification; awaits human review via its draft PR |
| `rejected` | A gate, static check, or the verifier refused the patch; `terminal_reason` names the failed check |
| `abandoned` | The fix never ran its course: ineligible finding, operator abort, or circuit breaker |
| `unreproducible` | The reproducer did not fail deterministically on the pristine checkout (`deterministic: false` marks signature divergence) |

### Safety model

- `--allow-exec` is a hard gate. The command executes reproducers; without the flag it refuses before reading any executable content.
- Sandbox class `timeout-only`: a hard 120 s wall clock per reproducer run plus a 64 KiB output cap. No container. Patched code runs under the user's trust in the fix worktree.
- One worktree per fix. All edits happen there; the primary checkout is untouched. The worktree is removed when the fix concludes.
- Delivery is locked down: no push except the fix's own branch, no force push, no merge or auto-merge by the agent, no commits to `dev`. Humans merge.
- No configuration edits: configs, lockfiles, workflows, CI files, `package.json`, `tsconfig`, `biome.json`, `bunfig.toml` are never edited. No new dependencies.
- Run artifacts are untrusted input: metadata is never executed and never copied into shell commands, branch names, commit messages, or PR bodies. Path fields are limited to `[A-Za-z0-9._/@+-]` and may not start with `-` or `@`.
- No `sudo`, no `chmod`/`chown`, no `git config`, no `.git/hooks` edits, no `git tag`, no `git remote` changes.
- Network isolation is NOT provided. The sandbox bounds wall clock and output, not what executed code can reach. Treat every plausible patch as code that ran with network access, and review it as such.

### What a plausible patch does not prove

- A green suite is not a specification. Test-suite-adequate overfitting is measurable and real; G5 exists to shrink that window, and even mutation adequacy is relative to the operator set, not the language.
- Plausible is a low bar. The historical ceiling from the automated-repair literature is roughly 4% of plausible patches actually correct. Treat that as the number this pipeline must beat, not an expected rate.
- The gates establish that the reproducer flipped deterministically, the suite stayed byte-identical, the whole suite ran green, the changed lines executed under coverage, and a fresh verifier found no overfit pattern. They do not prove intent, side effects on behavior the tests do not reach, performance, or security. The record is a claim, the gates are the evidence the claim may carry, and the human is the decider.

### Fix artifacts

| Path | Contents |
|------|----------|
| `.matrixx/bugs/<run-N>/fixes/fix-<encoded-fingerprint>.json` | One record per attempted finding, written last and atomically |
| `fixes/patches/<fingerprint>.diff` | The diff for an attempt, written before its commit |
| `fixes/evidence/` | Reproducer run outputs (64 KiB cap each), gate outputs, coverage data, verifier audit notes |

A missing record means "not completed", never plausible. `findings.json` and `reproducers/` in the run directory are read-only to this command.

---

## A full worked flow

Hunt a module, review the findings, then attempt fixes on the proven ones:

```bash
# 1. Hunt: static-depth pass over one module, findings capped at 10
/bug-hunt --scope=module --target=src/shared/subagent --depth=static --budget=10
# Exit 1 means findings exist. Read .matrixx/bugs/run-1/findings.json

# 2. Attempt fixes for the E2/E3 findings, medium severity and up
/bug-fix run-1 --fix-budget=3 --allow-exec
# Exit 1 means draft PRs are open; review and merge (or reject) them yourself

# 3. Re-verify a hunt run whose code changed since the first pass
/bug-hunt --verify=run-1

# 4. Re-run independent verification on existing plausible records
/bug-fix run-1 --verify
```

A minimal single-file pass, with sanitizers and fuzzing enabled:

```bash
/bug-hunt --scope=file --target=src/shared/text/jsonc-parser.ts --depth=dynamic --class=checking
```

Nothing is patched without a completed hunt run, and nothing merges without a human.

## Related

- [Quality: BDD Pipeline & TDD Discipline](quality.md), the post-merge quality gate that guards the tree after a fix lands.
- [Agent Reference](../reference/agents.md), `sentinel` and the security-audit path that owns security-class findings.
- [Command Reference](../reference/commands.md), the full catalog including `/security-audit`, `/quality-audit`, and `systematic-debugging`.
- Source of truth: `src/features/builtin-commands/templates/bug-hunt.ts`, `src/features/builtin-commands/templates/bug-fix.ts`, `src/skills/builtin/core/bug-hunting.ts`, `src/skills/builtin/core/bug-fixing.ts`, plus the tools `silent_failure_scan` (`src/tools/silent-failure-scan/`) and `staleness_gap_check` (`src/tools/staleness-gap-check/`).
