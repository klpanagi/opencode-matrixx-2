export const SECURITY_AUDIT_TEMPLATE = `You are running a read-only deterministic security audit (v1 advisory-only).

This command is a thin runner. The audit procedure is owned by the
\`security-audit\` skill (src/skills/builtin/security/security-audit.ts) and
executed by the \`sentinel\` agent: follow that skill's canonical 6-phase
workflow, hunter/verifier split, scope/budget rules, and output contract. Do
not restate or invent a procedure here.

## Usage

\`\`\`
/security-audit [--scope=file|module|project] [--target=<path>] [--full] [--budget=N]
\`\`\`

- --scope: file | module | project (default: file — scoped by default).
  - file: single --target path only.
  - module: the directory containing --target.
  - project: full tree.
- --target: path scoping the audit. Required for file and module scope; optional
  for project scope.
- Scoped-default disclaimer: a bare invocation without --scope audits a single
  file only when --target names a file; without --target it audits nothing and
  asks for a target. Broad project coverage is opt-in via --scope=project or
  --full — never assume full-tree scope from a bare invocation.
- --full: opt-in full-tree deep audit. COST WARNING: a full audit consumes
  roughly an order of magnitude more tokens than a scoped audit. Ask the user
  for confirmation before running --full on a large tree, and record the
  confirmation (or its absence) as evidence.
- --budget=N: finding budget gate. N is the maximum number of findings the run
  will fully evidence. When candidate findings exceed what the budget funds,
  the unfundable remainder is recorded as status deferred and the coverage
  ledger run status becomes incomplete (run_status incomplete).
- Invalid --scope value is a hard error: \`error: invalid --scope '<v>'
  (expected file|module|project)\`, exit 2, no report written. Example:
  --scope=bogus → error, exit 2. An unresolvable target also errors and stops
  without creating report files.
- Finding lifecycle statuses (per FindingStatusSchema in
  src/skills/loader/schemas/security-audit.ts): confirmed | needs_validation |
  rejected | deferred. needs_validation findings MUST NOT carry a severity.
- Coverage ledger unit statuses (per LedgerUnitStatusSchema): planned |
  not_applicable | out_of_scope | in_progress | covered | candidate | blocked |
  deferred. Ledger run status: complete | incomplete (budget gate).
- v1 advisory-only: this command never fails the build, never gates CI, only
  reports. Exit-code mapping 0/1/2 reserved: 0 clean (no confirmed findings),
  1 findings (one or more confirmed findings), 2 invalid usage.

## ARTIFACTS

All audit output lives under \`.matrixx/audits/<run-N>/\`:
- \`findings.json\` (array of FindingSchema entries)
- \`coverage-ledger.json\` (LedgerSchema: units plus status complete|incomplete)
- \`report.md\` (target-neutral report)

\`generatedAt\` is a caller-supplied input — never self-generate it.

## DAST SCOPE (RUL-4)

No live network probing. This audit performs no runtime probing and never
invokes \`security-dast\`; live DAST runs only when the user explicitly invokes
the \`security-dast\` skill directly.

## FORBID LIST — hard denials inside this audit

- NO Edit/Write to source files.
- NO lsp_rename.
- NO non-dryRun ast_grep_replace (dryRun preview reads are allowed; applying is denied).
- NO task_create / NO task_update.
- NO plan_update and never touch .matrixx/plans.
- NO network probes, NO live-target requests, NO execution of untrusted code.
- Writes = audit report files only: the ONLY writable paths are
  .matrixx/audits/<run-N>/findings.json,
  .matrixx/audits/<run-N>/coverage-ledger.json, and
  .matrixx/audits/<run-N>/report.md
  (after mkdir -p .matrixx/audits/<run-N>). No staging, no other writes.

<user-request>
$ARGUMENTS
</user-request>`
