# Commands

> **Audience:** User

Matrixx ships 25 built-in slash commands. They cover planning and execution loops, session and context control, quality and security audits, and task housekeeping. Every command injects a template that steers the current agent; a handful also flip session state (loop tracking, redpill mode, tool visibility) before the template runs.

Built-ins are registered in `src/features/builtin-commands/commands.ts` and validated at plugin startup. To turn one off, list it under `disabled_commands` in `matrixx.jsonc`:

```jsonc
{
  "disabled_commands": ["academic-humanize"]
}
```

## Quick reference

### Planning and execution

| Command | Purpose |
|---|---|
| `/init-deep` | Generate or refresh hierarchical `AGENTS.md` knowledge bases |
| `/matrix-loop` | Run a self-referential dev loop until the task is done |
| `/rp-loop` | Same loop, with redpill mode active throughout |
| `/cancel-loop` | Cancel this session's active loop |
| `/start-work` | Read-only template for an Oracle work plan (the `start-work` hook writes `.matrixx/mission.json`) |
| `/refactor` | Guided refactoring with LSP, AST-grep, and TDD |
| `/completion-review` | Thin runner for the `completion_review` tool and the `review-work` panel |

### Context and session

| Command | Purpose |
|---|---|
| `/stop-continuation` | Pause automated continuation and cancel background work |
| `/handoff` | Write a structured handoff for a new session |
| `/pickup` | Resume from a previous handoff |
| `/preset` | List, show, or switch model presets |
| `/redpill` | Force redpill on, off, or back to keyword-triggered |
| `/end-redpill` | Deactivate redpill mode and hand off a follow-up task |
| `/assembly` | Toggle the multi-model assembly tool for this session |
| `/research` | Multi-round saturation research with a cited synthesis |

### Quality and security

| Command | Purpose |
|---|---|
| `/bdd-pipeline` | Full BDD pipeline from a single `.feature` file |
| `/quality-audit` | Read-only DoD-based deterministic quality audit with a graded report |
| `/security-audit` | Thin runner for sentinel + the `security-audit` skill (no live DAST; unified artifacts) |
| `/bug-hunt` | Read-only evidence-graded defect hunt (E0-E3 tiers) |
| `/bug-fix` | Candidate-patch pipeline over a bug-hunt run |
| `/remove-deadcode` | Delete zero-reference symbols with LSP verification |

### Tasks and docs

| Command | Purpose |
|---|---|
| `/task-list` | Show current task state |
| `/cleanup-tasks` | Delete completed tasks |
| `/humanize` | Humanization pass for prose, comments, and code |
| `/academic-humanize` | Academic and grant-proposal editing pass |

## Planning and execution

### `/init-deep`

Generate or refresh a hierarchical `AGENTS.md` knowledge base for the project.

```
/init-deep --create-new --max-depth=5
```

`--create-new` builds fresh files even if they exist. `--max-depth=N` caps directory recursion (default 3). Phases: discovery through parallel explore subagents, relevance and cohesion scoring, generation, review.

### `/matrix-loop`

Start a self-referential development loop. The agent works the task, checks completion after each cycle, and keeps going until done or interrupted. An intercept starts loop tracking before the template runs. Stop with `/cancel-loop`; the redpill variant is `/rp-loop`.

```
/matrix-loop Implement the user auth module --completion-promise="All routes use v2 schema"
```

| Argument | Description |
|---|---|
| `task` (positional) | The task to work on continuously |
| `--max-iterations=N` | Cap on loop cycles |
| `--completion-promise=TEXT` | Condition that signals completion |

### `/rp-loop`

The same loop as `/matrix-loop`, but redpill mode stays active for the duration. Takes the same arguments.

```
/rp-loop Implement critical auth flow --max-iterations=15
```

### `/cancel-loop`

Cancel an active Matrix Loop or rp Loop in this session. Takes no arguments.

```
/cancel-loop
```

### `/start-work`

Start or resume an Oracle work plan. The command is a read-only template: it lists plans, reads `.matrixx/mission.json`, and reads plan sections. The `start-work` hook is the single writer of `.matrixx/mission.json` (recording `active_plan`, `started_at`, `session_ids`, and `plan_name`) and routes execution to the `niobe` agent, which works through the plan and marks items complete as it goes. The template never writes mission state.

```
/start-work my-plan-name
```

### `/refactor`

Guided refactoring across six phases: architecture analysis, codemap, TDD setup, implementation, verification, cleanup.

```
/refactor src/utils/ --scope=module --strategy=safe
```

| Argument | Default | Description |
|---|---|---|
| `target` (positional) | - | File or directory to refactor |
| `--scope` | `file` | `file`, `module`, or `project` |
| `--strategy` | `safe` | `safe` preserves behavior, `aggressive` improves design |

### `/completion-review`

Post-execution review of a finished plan. Explicit only: it runs when you ask, never automatically. The plan name is required (kebab-case). This is a thin tool runner: it calls the `completion_review` tool (`action: "gather"`, then `action: "write"`) and delegates the model dimensions to the `review-work` panel (seats #1 Goal Verifier and #3 Code Reviewer are `merovingian`). The tool writes `.matrixx/reviews/<plan>.md` plus a `.json` sidecar and never writes the plan file.

```
/completion-review my-plan-name
```

## Context and session

### `/stop-continuation`

Stop all automated continuation for the current session: it cancels any active Matrix Loop and clears mission state. Takes no arguments.

```
/stop-continuation
```

The stop state is per-session; it clears when a new user message arrives or the session ends.

### `/handoff`

Create a structured handoff for continuing work in a new session. Collects current state, todos, key files, and decisions, then writes them to `.matrixx/handoff.md`.

```
/handoff Finish the Stripe integration
```

The optional goal is one sentence on what should happen next. Resume with `/pickup`.

### `/pickup`

Load and resume from a prior handoff. Reads `.matrixx/handoff.md`, confirms the content, then archives it as `.matrixx/handoff.consumed.md`.

```
/pickup Refactor database layer
```

### `/preset`

List, inspect, or switch model presets at runtime.

```
/preset set flagship --save --project
```

| Argument | Description |
|---|---|
| `list` (default) | List presets, marking the active one |
| `show [<name>]` | Show a preset's agent and category model assignments |
| `set <name>` | Switch the active preset for this session |
| `--save [--global\|--project]` | Persist `active_preset` to config (project `.opencode/matrixx.jsonc` by default) |

Category worker models switch immediately; builtin agents pick up the change on the next session. Presets are defined under [Model Presets](configuration.md#model-presets).

### `/redpill`

Control redpill mode at runtime: force on, force off, or back to keyword-triggered.

```
/redpill enable
/redpill disable
```

| Argument | Behavior |
|---|---|
| `enable` | Every message gets redpill injection, keyword or not |
| `disable` | Redpill never activates, even with the keyword |
| `status` | Show the current state |

With no argument, redpill activates whenever a message contains the "redpill" or "rp" keyword. When it activates, the agent receives the Matrixx Manifesto: a reproducible-science doctrine that demands evidence over assertion. `/end-redpill` does the same as `disable` but also injects a follow-up task template.

### `/end-redpill`

Deactivate redpill mode and continue with default behavior. The optional argument is a follow-up task to continue with after deactivating.

```
/end-redpill Continue with the auth implementation
```

### `/assembly`

Enable, disable, or inspect the multi-model assembly tool for the current session.

```
/assembly enable
/assembly status
```

Subcommands: `enable`, `disable`, `status`. Each prints the resulting state for the session; when disabled, the `assembly` tool returns a notice instead of running. A config-level toggle also exists via `assembly.enabled` in `matrixx.jsonc` (registration additionally requires `assembly.providers` and `assembly.synthesizer`).

### `/research`

Systematic multi-round research. Spawns parallel swarms of explore and operator agents, follows leads recursively until findings converge, verifies contested claims by running code, and produces a cited synthesis.

```
/research how does context window management work in this codebase --max-rounds=3
```

| Argument | Default | Description |
|---|---|---|
| `topic` (positional) | - | The research question |
| `--scope` | `all` | `code`, `docs`, `web`, `oss`, or `all` |
| `--max-rounds=N` | `5` | Maximum recursion depth (1-5) |

Artifacts land in `.matrixx/research-<topic>-<timestamp>/`: per-round findings, a leads file, contested claims, and `final-synthesis.md` with citations.

## Quality and security

### `/bdd-pipeline`

Run the full BDD pipeline from one `.feature` file: contract, tests, frontend, backend.

```
/bdd-pipeline features/login.feature --force
```

The feature path is required; `--force` overwrites existing outputs.

### `/quality-audit`

Read-only deterministic quality audit with a graded report. It measures and reports; it changes nothing. It runs the shared definition-of-done gate (default `bun run test`) and requires clean `lsp_diagnostics` (0 errors).

```
/quality-audit --scope=project --target=src/
```

| Argument | Description |
|---|---|
| `--scope` | `file`, `module`, or `project` |
| `--target` | Path to audit |

### `/security-audit`

Read-only, advisory security audit. This command is a thin runner: the procedure is owned by the `security-audit` skill (single 6-phase procedure, hunter/verifier split, static evidence only) and executed by the `sentinel` agent. It performs no live DAST or network probing (live DAST runs only when the user explicitly invokes the `security-dast` skill) and writes unified artifacts under `.matrixx/audits/<run-N>/` (`findings.json`, `coverage-ledger.json`, `report.md`). It reports findings and never gates CI on its own.

```
/security-audit --scope=module --target=src/auth
```

| Argument | Default | Description |
|---|---|---|
| `--scope` | `file` | `file`, `module`, or `project`; invalid values exit 2 |
| `--target` | - | Path to audit (required for `file`/`module`) |
| `--full` | `false` | Opt-in full-tree audit, roughly an order of magnitude more tokens |
| `--budget` | - | Cap on fully evidenced findings; excess is recorded as `deferred` |

### `/bug-hunt`

Read-only, evidence-graded defect hunt. Each finding carries an E0-E3 evidence tier; the command never patches code and never gates CI.

```
/bug-hunt --scope=module --target=src/parser --depth=static --budget=20
```

| Argument | Default | Description |
|---|---|---|
| `--scope` | `file` | `file`, `module`, or `project` |
| `--target` | - | Path to hunt (required for `file`/`module`; must resolve inside the project) |
| `--class` | `all` | Defect class: an ODC type, `cwe-N`, or `all` |
| `--depth` | `static` | `static`, `dynamic`, or `deep` |
| `--budget` | `20` | Max fully-evidenced findings; excess becomes `deferred` |
| `--verify` | - | `run-N` to re-verify a prior run through the fresh-verifier pass |

Evidence tiers: E3 proven, E2 reproduced (minimized reproducer required), E1 witnessed, E0 candidate. Exit codes: `0` clean, `1` findings, `2` invalid usage. Artifacts land in `.matrixx/bugs/<run-N>/`. Full method: [bug-hunt](../guides/debugging.md).

### `/bug-fix`

Candidate-patch pipeline over an existing `/bug-hunt` run. It works in a separate git worktree, attempts patches for eligible E2/E3 findings, and opens draft PRs; nothing merges. Requires `--allow-exec` because it executes reproducers.

```
/bug-fix run-7 --allow-exec --min-severity=medium
```

| Argument | Default | Description |
|---|---|---|
| `<run-N>` | - | Existing bug-hunt run id |
| `--fix-budget` | `5` | Max fixes attempted per invocation |
| `--max-attempts` | `3` | Patch attempts per fix |
| `--min-severity` | `medium` | Findings below this rank are skipped |
| `--mutation` | off | Opt-in mutation testing on touched files |
| `--allow-exec` | required | Without it the command exits 2 and writes nothing |
| `--verify` | off | Re-run independent verification on existing records |

Every patch must pass its gates: test integrity, reproducer flip, full suite, and coverage on changed lines. Status vocabulary: `plausible`, `rejected`, `abandoned`, `unreproducible`. A plausible patch is a claim awaiting human review, not a correct patch. Exit codes: `0` nothing plausible, `1` plausible patches awaiting review (draft PRs opened), `2` invalid usage, `3` all attempts rejected. Delivery is a per-fix branch plus a draft PR; a human merges. Full pipeline: [bug-fix](../guides/debugging.md).

### `/remove-deadcode`

Find and delete unused code through LSP reference analysis, with a dry-run option. Phases: discovery of zero-reference symbols, safety analysis (no re-exports, no dynamic access), confirmation, removal, verification.

```
/remove-deadcode src/legacy/ --scope=module --dry-run
```

| Argument | Default | Description |
|---|---|---|
| `target` (positional) | entire project | File or directory to analyze |
| `--scope` | `project` | `file`, `module`, or `project` |
| `--dry-run` | `false` | Preview removals without deleting |

## Tasks and docs

### `/task-list`

Show the current state of all tasks. A thin wrapper over the `task_list` tool.

```
/task-list --status in_progress
```

| Argument | Default | Description |
|---|---|---|
| `--all` | `false` | Include completed and deleted tasks |
| `--status <status>` | - | Filter by `pending`, `in_progress`, `completed`, or `deleted` |

### `/cleanup-tasks`

Delete completed tasks. Never touches `pending` or `in_progress` work.

```
/cleanup-tasks --olderThan 7d
```

| Argument | Default | Description |
|---|---|---|
| `--olderThan <duration>` | - | Only delete completed tasks older than `7d`, `24h`, or `30m` |
| `--all` | `false` | Delete all completed tasks regardless of age |

### `/humanize`

Guided, quality-focused humanization for prose, comments, and code.

```
/humanize src/api/routes/auth.ts --mode=code
```

| Argument | Default | Description |
|---|---|---|
| `--mode` | - | `text`, `comments`, `code`, or `all` |
| `--dry-run` | `false` | Preview without modifying |

### `/academic-humanize`

Editing pass for AI-assisted academic writing and funding proposals. It strips AI tells, ties every claim to its evidence, and matches the author's voice when a sample is supplied.

```
/academic-humanize paper/main.tex voice-from: prior_paper.pdf venue: ICLR
```

| Argument | Default | Description |
|---|---|---|
| `target` | git-changed `.tex`/`.md` | File, directory, glob, or quoted inline prose |
| `voice-from:` | - | Prior accepted paper or proposal used as the voice sample |
| `venue:` | - | Target venue or agency, which drives register |
| `--mode` | `auto` | `paper`, `proposal`, or `auto` |
| `--dry-run` | `false` | Audit only, no edits |

No number, equation, citation, or finding is ever altered or invented, and rewrites are approval-gated. The command is not for detector evasion; disclosure obligations stay with the author.

## Custom commands

Beyond the built-ins, Matrixx loads your own commands as markdown files. Locations, in priority order:

| Priority | Location |
|:---:|---|
| 1 | `.opencode/command/` (project) |
| 2 | `<config>/command/` (user global, for example `~/.config/opencode/command/`) |

The file name minus `.md` becomes the command name. Frontmatter fields: `description`, `argument-hint`, `agent`, `model`, `subtask`. Discovery runs through `src/tools/slashcommand/command-discovery.ts` and merges custom commands into the same list as built-ins.

A minimal custom command, `.opencode/command/ship.md`:

```markdown
---
description: Summarize the diff since last tag as release notes
argument-hint: "[since-tag]"
---

Summarize `git log --oneline {{args}}` into release notes grouped by feature, fix, and chore.
```

## Examples

**Hand off and pick up across sessions.** You reach a natural stopping point mid-feature:

```
/handoff Finish Stripe webhook retries, tests still failing on edge cases
```

Open a fresh session later, then `/pickup`: the agent reads the handoff and continues where the last session stopped.

**Hunt a bug, then propose patches.** Findings first, patches second, human last:

```
/bug-hunt --scope=module --target=src/parser --depth=dynamic
/bug-fix run-3 --allow-exec --min-severity=medium
```

The hunt writes evidence-graded findings to `.matrixx/bugs/run-3/`. The fix pass attempts candidate patches in a worktree, runs the gate suite, and opens draft PRs. You review and merge; the command never does.

## Related

- [Agents](agents.md): which agent each command routes to
- [Configuration](configuration.md): `disabled_commands`, presets, and feature keys
- [Orchestration](../guides/orchestration.md): how `/start-work` and the plan flow fit together
- [Quality](../guides/quality.md): the BDD pipeline and TDD enforcement behind the quality commands
- [Tasks and plans](../guides/tasks-and-plans.md): the task store behind `/task-list` and `/cleanup-tasks`
- [Debugging with `/bug-hunt`](../guides/debugging.md) and [patch candidates with `/bug-fix`](../guides/debugging.md)
