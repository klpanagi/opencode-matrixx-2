# Agents

> **Audience:** User

Matrixx ships 22 built-in agents: 14 core agents that cover orchestration, planning, research, and domain work, plus 8 `mouse-*` workers that act as depth-1 leaf executors. Agents are roles, not models. No agent hardcodes a model; every agent runs on whatever model your setup resolves, and each agent carries tuned settings such as temperature, token caps, permissions, and attached skills. You can override those settings per agent, or disable agents entirely, through configuration.

Definitions live in `src/agents/definitions/<name>.ts` (or `<name>/`), and the registry wires them in `src/agents/registry/index.ts`. You rarely need those files unless you want the full prompt behind an agent. This page covers the roster, model resolution, and configuration.

## Quick reference

### Core agents (14)

| Agent | Mode | Temp | Role |
|-------|------|------|------|
| `morpheus` | primary | - | Primary orchestrator. Plans, delegates, verifies. |
| `keymaker` | primary | - | Autonomous deep worker for long self-directed tasks. |
| `niobe` | primary | 0.1 | Session orchestrator. Reachable only through `/start-work`. |
| `oracle` | all | - | Dynamic plan builder. Writes plans to `.matrixx/plans/`. |
| `merovingian` | subagent | 0.1 | Read-only consultant for hard faults and architecture. |
| `operator` | subagent | 0.1 | Librarian. Remote repos, official docs, web research. |
| `trinity` | subagent | 0.1 | Contextual grep. Answers "where is X?" questions. |
| `construct` | subagent | 0.1 | Multimodal analysis of PDFs, images, and diagrams. |
| `seraph` | subagent | 0.3 | Pre-planning ambiguity and failure-point analysis. |
| `smith` | subagent | 0.1 | Plan reviewer with an approval-biased gate. |
| `cipher` | all | 0.1 | DSL engineering specialist. Loads all 11 `dsl-*` skills. |
| `sentinel` | all | 0.1 | Security auditor with a read-only invariant. |
| `sati` | subagent | 0.1 | Frontend specialist. Loads 8 frontend and browser skills. |
| `analyst` | all | 0.1 | Steam value-for-money analyst with live evidence contracts. |

A `-` in the Temp column means the agent does not set an explicit temperature; it inherits whatever the resolved model defaults to.

### Mouse workers (8)

Every mouse worker is `subagent` mode with temperature 0.1. They are depth-1 leaves: the runtime grants them no delegation tools, so they execute the work themselves and report back. Pick the worker that matches the job.

| Worker | Focus | Typical use |
|--------|-------|-------------|
| `mouse-construct` | Frontend, UI/UX, design, styling, animation | Visual and UI implementation on a dedicated leaf |
| `mouse-source` | Hard, logic-heavy tasks | Give clear goals only, not step-by-step instructions |
| `mouse-rabbit-hole` | Deep research before action | Hairy problems that need deep understanding |
| `mouse-glitch` | Creative, unconventional approaches | Complex problems beyond standard patterns |
| `mouse-bullet-time` | Trivial tasks | Single-file changes, typo fixes, simple modifications |
| `mouse-blue-pill` | Misc, low effort | Tasks that fit no other category |
| `mouse-the-one` | Misc, high effort | Misc tasks needing substantial work |
| `mouse-transmission` | Docs and prose | Documentation and technical writing |

## Modes

The `mode` field controls where an agent can appear:

| Mode | Behavior |
|------|----------|
| `primary` | Runs sessions as the active agent. |
| `subagent` | Invokable only through delegation. |
| `all` | Both roles: usable directly and delegatable. |

## How delegation works

Work moves through the `subagent` tool. A call returns a `sessionID` immediately and the parent keeps working; when the child finishes, its completion message wakes the session. There is no sync mode and no polling path.

- For a follow-up on a finished child, send the next prompt with the same `sessionID`.
- To read what a child did, call `session_read` with its session ID once for the transcript.
- To run work in parallel, plan with `task_create` and mark dependencies with `blockedBy`. Unblocked tasks form a wave and run concurrently; blocked tasks wait for the next wave.
- Keep the prompt self-contained. The child starts with fresh context and sees nothing from your session unless you put it in the prompt.

## Picking an agent

| Situation | Reach for |
|-----------|-----------|
| Ambiguous request before planning | `seraph` |
| Plan a multi-step effort | `oracle`, then run the plan through `/start-work` |
| Review a plan before execution | `smith` |
| Hard bug, read-only diagnosis | `merovingian` |
| Question about a library or remote repo | `operator` |
| Find where something is implemented | `trinity` |
| Read a PDF, image, or diagram | `construct` |
| Grammar, parser, codegen, metamodel work | `cipher` |
| Security audit or threat modeling | `sentinel` |
| Best-value Steam game or deal check | `analyst` |
| Frontend implementation | `sati`, or `mouse-construct` for lighter UI work |
| Trivial single-file fix | `mouse-bullet-time` |
| Deep, research-heavy investigation | `mouse-rabbit-hole` |
| Documentation or prose | `mouse-transmission` |

## Core agents in detail

### Primary orchestrators

**morpheus** is the default entry point for most work and the delegation hub. It plans with atomic tasks, fires subagents in parallel, and verifies results with its own tools instead of trusting self-reports. It is the only core agent allowed to ask you clarifying questions mid-task: the `question` tool is explicitly allowed in its permission set. Its response cap is 24,000 tokens.

**keymaker** is the second primary agent, built for autonomous deep execution. It gets a 32,000-token response cap and `reasoningEffort: medium`, and adjusts its prompt to the resolved model family. Reach for keymaker when one long self-directed run beats many small delegations.

### Session orchestrator

**niobe** runs implementation sessions. It uses temperature 0.1 and is deliberately excluded from the general delegation pool: the registry skips it when building delegatable agents, and the only way to work with niobe is a session started through `/start-work`. Morpheus keeps a referral row pointing at it, so delegation tables still mention where niobe fits.

### Planners and reviewers

**oracle** is the plan builder. It runs in mode `all` and is assembled at runtime by `buildOracleAgentConfig()` instead of from a static definition, which is why the registry's static source list excludes it. Oracle writes plan files to `.matrixx/plans/`; executors read them through `/start-work`.

**seraph** analyzes a request before planning starts: hidden intentions, ambiguities, and the points where an executor is most likely to fail. It runs at temperature 0.3, higher than every other verified setting in the roster, because its job is divergence spotting rather than precision.

**smith** reviews plans against clarity, verifiability, and completeness. It is approval-biased: it endorses a plan or rejects it with concrete gaps, with no "looks good but" middle ground.

**merovingian** is the read-only consultant for hard faults and high-difficulty design. Temperature 0.1. It carries two attached skills, `market-data-robustness-review` and `resilience-failure-hunting`, and reports findings without editing anything.

### Research and analysis

**operator** is the Librarian. It searches remote repositories with the GitHub CLI, pulls official library docs through Context7, and runs web research. Use it whenever an answer depends on sources outside your repo.

**trinity** is contextual grep for the codebase. It answers "where is this implemented?" and "which files use this pattern?" so executors do not burn their own context on discovery. Fire several trinity calls in parallel for broad searches.

**construct** interprets media that plain reads cannot: PDFs, images, diagrams, and office documents. Its permissions are restricted to `read`, `document_to_markdown`, and `subagent`. It extracts only what was asked for, which keeps large files out of the main session's context.

### Domain specialists

**cipher** is the DSL engineering lead: grammar design (BNF, EBNF, PEG), parsers, type systems, transpilers, and metamodeling with textX, PyEcore, or ANTLR4. Mode `all`, temperature 0.1. Instead of a monolithic prompt, cipher loads all 11 `dsl-*` skills at build time. Any agent can load the same skills through `load_skills`; cipher just carries all of them by default.

**sentinel** is the security auditor: SAST, DAST, dependency auditing, secrets, API review, cryptography, and infrastructure hardening. Mode `all`, temperature 0.1, with a hard read-only invariant enforced through permissions (`edit` and `task` are denied). It loads all 10 `security-*` skills and produces structured audit reports with severity classification. It finds and reports; it never fixes.

**sati** is the frontend specialist for React, Next.js, Svelte, and SvelteKit, covering accessibility, performance, testing, state and data patterns, and build tooling. Mode `subagent`, temperature 0.1, and self-contained: the `task` tool is denied in its permission set, so it does the work itself. Eight skills are attached: `react-nextjs-patterns`, `svelte-sveltekit-patterns`, `frontend-a11y`, `frontend-perf`, `frontend-testing`, `frontend-state-data`, `frontend-build-tooling`, and `playwright`.

**analyst** is the Steam value-for-money analyst. It finds the best-value games on sale on Steam right now and proves every pick with live-fetched evidence: prices and discount depth, review ratios with Wilson 95% lower bounds, and historical lows via CheapShark. It ranks picks with a reproducible value formula (`costPerQHour`, `qualityAdjustedPrice`), red-teams its own picks with counter-evidence, and closes with a falsifiability clause plus re-verify commands. Mode `all`, temperature 0.1, with `edit` and `task` denied in its permission set. When a value cannot be fetched, it writes an `UNAVAILABLE` marker instead of estimating or filling from memory.

## Model resolution

No agent names a model. At startup the registry resolves one model per agent in this order:

1. The `global_model` override, if set.
2. The model selected in the UI, if any.
3. Overrides from user config or `agents_file`.
4. The agent's own model requirements and fallback chain.
5. The system default model.

Because resolution is dynamic, a roster table with model names would go stale. To see the current fallback chains, read `src/agents/AGENTS.md` in the Matrixx repository. To pin a model for one agent, use an override (below). A per-agent `fallbackChain` override is also available if you need a custom chain rather than a single pin.

## Prompt sources per model family

Several agents adjust their prompt to the resolved model family. This is why a model change can subtly change agent behavior even when settings stay the same.

| Agent | Prompt sources | Switching |
|-------|----------------|-----------|
| `niobe` | `default`, `gpt` | Chosen from the resolved model |
| mouse workers | `default`, `gpt`, `deepseek`, `mimo`, `qwen` | Chosen from the resolved model |
| `morpheus`, `keymaker` | One prompt with model-aware sections | Sections toggle on model family |

## Configuring agents

Three configuration surfaces:

1. **`agents_file` (preferred).** A pointer to an external agents file. The default is `matrixx.agents.jsonc` next to your matrixx config.
2. **`agents` (deprecated).** Inline overrides in your matrixx config. They deep-merge with the file's entries: for the same agent name, inline fields win field by field. Existing setups keep working; new setups should use `agents_file`.
3. **`disabled_agents`.** A list of built-in agent names to remove from the roster.

Each agent entry accepts these fields, validated against the schema:

| Field | Type | Purpose |
|-------|------|---------|
| `model` | string | Model pin. Deprecated; prefer `category`. |
| `variant` | string | Model variant. |
| `category` | string | Inherit model and settings from a category config. |
| `skills` | string[] | Skill names injected into the agent's prompt. |
| `request` | object | Provider request settings (`settings`, `headers`, `body`). |
| `system` | string | Replace the system prompt. |
| `system_append` | string | Append to the system prompt. Supports `file://` URIs. |
| `disabled` | boolean | Disable this specific agent. |
| `steps` | number | Step limit. |
| `permissions` | array | Permission rules: `{ action, resource, effect }` with effect `allow`, `deny`, or `ask`. |
| `description` | string | Override the delegation description. |
| `mode` | string | `primary`, `subagent`, or `all`. |
| `color` | string | UI color, hex format. |
| `fallbackChain` | array | Custom fallback chain; overrides the default for this agent. |

The `permissions` entries follow the `{ "action": string, "resource": string, "effect": "allow" | "deny" | "ask" }` shape. Built-in agents already ship tuned permissions:

| Agent | Built-in permission note |
|-------|--------------------------|
| `morpheus` | `question` explicitly allowed |
| `construct` | Allow-list only: `read`, `document_to_markdown`, `subagent` |
| `sentinel` | `edit` and `task` denied (read-only invariant) |
| `sati` | `task` denied (self-contained) |
| `analyst` | `edit` and `task` denied (read-only analysis) |

An override replaces the built-in rules for that agent, so copy the built-in entries you want to keep and add yours alongside them.

## Examples

### Override temperature and pin a model

`matrixx.jsonc`:

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",
  "agents_file": "matrixx.agents.jsonc"
}
```

`matrixx.agents.jsonc` (sibling file):

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",
  "agents": {
    "sentinel": {
      // Coldest sampling for audit work
      "request": { "body": { "temperature": 0.0 } }
    },
    "sati": {
      // Models resolve automatically; pin only when you must
      "model": "<provider>/<model>"
    }
  }
}
```

### Disable agents you never use

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",
  "disabled_agents": ["mouse-transmission", "mouse-blue-pill"]
}
```

Disabled agents are not registered, so they cannot be invoked or delegated to. The `disabled` field inside an agent entry does the same thing for a single entry in `agents_file`.

### Inject skills permanently

```jsonc
{
  "agents": {
    "mouse-source": {
      "skills": ["dsl-core", "dsl-grammar", "dsl-testing"]
    }
  }
}
```

This gives every `mouse-source` run the three DSL skills without a per-call `load_skills`. See [Skills](skills.md) for what each skill covers.

### Custom fallback chain

```jsonc
{
  "agents": {
    "smith": {
      // Shape: providers (string[]), model (string), optional variant
      "fallbackChain": [{ "providers": ["<provider>"], "model": "<model>", "variant": "<variant>" }]
    }
  }
}
```

The chain replaces that agent's default fallback chain. Values are provider-specific; check your provider's model IDs.

### Invoke an agent

```text
subagent(
  agent="mouse-bullet-time",
  load_skills=["git-master"],
  description="Commit current changes",
  prompt="Commit current changes. Follow the repo's commit message style."
)
```

Pick the worker that matches the job, pass `load_skills` for domain knowledge, and keep the prompt self-contained: the worker starts with fresh context.

### Run an implementation session

For planned work, do not delegate to niobe. Start the session instead: `/start-work` reads a plan from `.matrixx/plans/`, puts niobe in the driver's seat, and executes the plan's waves. See [Orchestration](../guides/orchestration.md) for the flow and [Overview](../getting-started/overview.md) for where `/start-work` sits in the loop.

## Gotchas

- The UI-selected model only applies to primary agents with no explicit model override. Subagents and overridden agents resolve through the remaining steps of the model order.
- `mouse-*` workers inherit their category's configured model, for example an active preset's per-category entry. Preset agent keys do not cover the `mouse-*` ids.
- A legacy V1 `tools` allow/deny map inside an override is dropped. The V2 way to control tool access is the `permissions` array.
- niobe never appears as a delegation target beyond a referral row. To implement with niobe, start the session with `/start-work`.
- Mode `all` agents (oracle, cipher, sentinel, analyst) can run sessions and be delegated to. Every other agent is exactly one of those.
- construct's allow-list omits `edit` on purpose. It extracts and reports; the parent session does the editing.

## Where definitions live

| Path | Contents |
|------|----------|
| `src/agents/definitions/morpheus.ts` | morpheus and its dynamic prompt builder |
| `src/agents/definitions/keymaker.ts` | keymaker |
| `src/agents/definitions/niobe/` | niobe, with model-specific prompt sources (`default`, `gpt`) |
| `src/agents/definitions/oracle/` | oracle build logic (`buildOracleAgentConfig`) |
| `src/agents/definitions/cipher.ts` | cipher and the `CIPHER_DSL_SKILLS` list |
| `src/agents/definitions/sentinel.ts` | sentinel and the `SENTINEL_SECURITY_SKILLS` list |
| `src/agents/definitions/sati.ts` | sati and the `SATI_FRONTEND_SKILLS` list |
| `src/agents/definitions/analyst.ts` | analyst and the `ANALYST_PROMPT_METADATA` metadata |
| `src/agents/definitions/{operator,trinity,construct,seraph,smith,merovingian}.ts` | the specialist agents |
| `src/agents/definitions/mouse/` | shared mouse prompt, with sources for `default`, `gpt`, `deepseek`, `mimo`, `qwen` |
| `src/agents/definitions/mouse-subagents.ts` | the 8 worker factories |
| `src/agents/registry/index.ts` | registry wiring, including the oracle and niobe exclusions |
| `src/config/schema/agent-names.ts` | the 22 valid names in `BuiltinAgentNameSchema` |

## Related

- [Skills](skills.md): the built-in skill catalog and `load_skills`
- [Tools](tools.md): tool catalog and policy
- [Commands](commands.md): built-in slash commands
- [Configuration](configuration.md): full configuration reference
- [Orchestration](../guides/orchestration.md): delegation flows and waves
- [Overview](../getting-started/overview.md): what Matrixx installs
