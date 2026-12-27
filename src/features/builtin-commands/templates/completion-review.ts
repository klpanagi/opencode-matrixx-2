import { GATE_HEURISTIC_WARNING, UNAVAILABLE_EVIDENCE_GAP } from "../../completion-review/admission-gate"
import { COMPLETION_REVIEW_VERDICT_SCHEMA_DESCRIPTION } from "../../completion-review/verdict-schema"

export const COMPLETION_REVIEW_TEMPLATE = `You are running a post-execution completion review of a finished plan.

## Triggering — LOCKED

This command is the ONLY trigger for a completion review. There is no other one:
no hook invokes it, no \`session.idle\` path invokes it, no \`progress.isComplete\`
path invokes it, and no Niobe step invokes it. A hook cannot run an agent,
so with explicit-only triggering there is deliberately NO automatic attach point.
That is the design, not a gap. Never install one, and never offer to.

## WHAT TO DO, IN THIS ORDER

This runner calls exposed TOOLS only. Every rubric evaluation happens inside the
\`completion_review\` tool; do not reimplement it in prose.

1. **Resolve the plan, or stop.** Take the plan name from \`<user-request>\`. Call
   \`plan_list\`, then \`plan_tasks\` for the named plan, then \`plan_read\` to read
   its body. \`plan_list\` SILENTLY SKIPS non-kebab filenames, so a non-kebab plan
   name yields an EMPTY resolution rather than an error. If the requested plan is
   absent from the result, ERROR CLEARLY AND STOP: name the plan, state that
   \`plan_list\` returned no match, and create no report file. Never proceed on an empty or partial resolution, and never substitute a different plan.

2. **Gather the deterministic inputs through the tool.** Call \`completion_review\`
   with \`action: "gather"\` and the resolved \`planName\`. The action is READ-ONLY:
   it validates the plan, gathers the facts, evaluates the admission gate,
   detects any missing model sections, and returns \`progress\`, \`admission\`,
   \`gathered\`, \`missingModelSections\`, and \`reportPaths\`. It writes nothing and
   invokes no agent. If it returns an error (for example \`plan_not_complete\` or
   \`plan_not_scorable\`), report the error and stop: create no report file and
   invoke no agent.

3. **Evaluate the admission gate BEFORE anything else, from the gather result.**
   Use the \`admission\` decision returned by \`completion_review\` action \`gather\`;
   never re-derive it. Admission requires \`isComplete === true\` AND
   \`needsTriage === false\` plus at least one independent corroborating signal.
   Decide never on \`isComplete\` alone. The three states below are already
   recorded in that \`admission\` decision; carry them into the report verbatim.

4. **Delegate the MODEL dimensions to the \`review-work\` panel.** Invoke the
   \`review-work\` panel once, final-only, after admission. Seats #1 Goal Verifier
   and #3 Code Reviewer are \`merovingian\`. Pass the panel the gather result and
   the plan context; it supplies MODEL dimensions 2, 3, 4, 6 and 8. It must never
   write the report into the plan file.

   The panel must return a verdict matching the verdict schema in
   \`completion-review/verdict-schema.ts\`: \`planName\`, the MODEL dimension
   scores 2, 3, 4, 6 and 8 with rationales, optional \`generatedAt\`, and the
   admission echo from the gather result.

${COMPLETION_REVIEW_VERDICT_SCHEMA_DESCRIPTION}

5. **Write the report through the tool.** Call \`completion_review\` with
   \`action: "write"\`, \`planName\`, the panel's \`modelDimensions\` from its verdict
   (dimension id -> \`{ score, rationale? }\`), and \`generatedAt\` (caller-supplied
   ISO-8601). The tool recomputes deterministic dimensions 1, 5 and 7 itself and
   rejects any deterministic id as model input. It writes
   \`.matrixx/reviews/<plan>.md\` and the \`.json\` sidecar together and never opens
   the plan file for writing.

6. **Report the path back to the user.** Return the \`reportPath\` and
   \`sidecarPath\` from the \`completion_review\` action \`write\` result. Do not
   modify the plan.

## THE ADMISSION GATE — never on \`isComplete\` alone

\`isComplete\` derives solely from the plan's own checkboxes, and those checkboxes
are flipped by the very fuzzy text-similarity heuristic the gatherer refuses to
trust. Admitting on \`isComplete\` alone would decide admission on the exact
artifact the report then labels untrustworthy. Admission therefore requires BOTH:

- **a.** \`isComplete === true\` AND \`needsTriage === false\`
  (\`needsTriage\` is checked FIRST, because a zero-checkbox plan is never
  complete and must be routed to triage), **and**
- **b.** at least one INDEPENDENT corroborating terminal signal — a linked task
  in terminal status or a notepad \`## Completion\` stamp — whose records account
  for the plan's declared work.

${GATE_HEURISTIC_WARNING}

### Three states

- **\`agree\`** — \`isComplete === true && !needsTriage && corroboration present &&
  corroboration accounts for the plan\`. The report records which signal admitted
  the plan.
- **\`disagree\`** — the signals conflict. **PROCEED and record \`gateDisagreement\`**
  as \`{ checkboxesSaysComplete, corroborationSaysComplete, resolved: "proceed",
  reason }\`, naming BOTH signals. Never silently pick a winner. Hard refusal is
  reserved for exactly two cases: vacuous completeness (\`needsTriage: true\`) or
  both signals saying incomplete.
- **\`unavailable\`** — corroboration is structurally absent (0 linked tasks AND
  0 stamps). Admit on \`isComplete\` + \`needsTriage === false\`, record
  \`gateEvidence: "unavailable"\` and the one-line reason below. You
  MUST NOT emit a \`gateDisagreement\` here — every legacy plan would then look
  like a disagreement and the field would be noise.
  Reason to record: ${UNAVAILABLE_EVIDENCE_GAP}.
  \`gateDisagreement\` is real but diagnostic-only: no code reads it; the renderer
  shows it to the human reader.

## THE FOUR REQUIRED PARTS

The report must carry all four, each under its own heading, and none is skipped
when its data is absent:

- **Summary**
- **Score**
- **Complexity**
- **Required Effort**

## CRITICAL

- Never write the report into the plan file. The plan records intent and progress;
  prose corrupts both, and a report appended there makes the progress counters
  absorb paragraphs they were never meant to count.
- A low score is ADVISORY. Nothing in this pipeline halts, retries or rejects a
  plan because of the number, and \`unscorable\` is never rendered as 0 — a
  not-scored plan emits no number at all.
- On an unfinished plan, create NO report file and invoke NO agent. Say the plan
  is not scorable yet.
- The report path is the one returned by \`completion_review\` action \`write\`;
  always report it back to the user together with the sidecar path.
`
