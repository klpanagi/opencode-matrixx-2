# AGENTS KNOWLEDGE BASE

## OVERVIEW

21 agent names in `BuiltinAgentNameSchema` (13 core agents + 8 `mouse-*` category workers) with factory functions, fallback chains, and model-specific prompt variants. Each agent has metadata (category, cost, triggers) and configurable tool restrictions.

`Smith` is the **pre-execution** reviewer (binary `[OKAY]`/`[REJECT]`, max 3 blockers).

## STRUCTURE

One home per agent: every definition lives under `definitions/`
(`NAME.ts`, or `NAME/` for multi-file agents: mouse, niobe, oracle).
Registry wiring lives only in `registry/`. Shared infra lives only in `shared/`.
The root `index.ts` is a compat barrel (definitions + registry + shared).

```
agents/
├── definitions/                # ONE HOME per agent (the rule: NAME.ts, or NAME/ if multi-file)
│   ├── morpheus.ts             # Main orchestrator
│   ├── keymaker.ts             # Autonomous deep worker
│   ├── seraph.ts               # Pre-planning analysis
│   ├── cipher.ts               # DSL engineering specialist
│   ├── sentinel.ts             # Security auditor
│   ├── merovingian.ts          # High-IQ consultation
│   ├── smith.ts                # Plan validator — pre-execution reviewer
│   ├── construct.ts            # Media analyzer
│   ├── sati.ts                 # Frontend specialist
│   ├── trinity.ts              # Codebase search
│   ├── operator.ts             # Library research
│   ├── mouse/                  # Delegated task executor (agent + model variants + shared)
│   ├── mouse-subagents.ts      # The 8 `mouse-*` category workers (Nested_Delegation block)
│   ├── niobe/                  # Master orchestrator (agent + default/gpt prompts)
│   ├── oracle/                 # Plan Builder / Planner (index + 7 prompt sections)
│   └── index.ts                # Definitions barrel (re-exports all 13)
├── registry/                   # Registry wiring ONLY (renamed from builtin-agents*)
│   ├── index.ts                # Sole registry entry (createBuiltinAgents, agentSources, agentMetadata)
│   ├── agent-overrides.ts
│   ├── available-skills.ts
│   ├── general-agents.ts
│   ├── keymaker-agent.ts       # maybeCreate* wiring (orchestrators only)
│   ├── model-resolution.ts
│   ├── morpheus-agent.ts
│   ├── niobe-agent.ts
│   └── resolve-file-uri.ts
├── shared/                     # Shared infra ONLY (no agent definitions)
│   ├── agent-builder.ts
│   ├── agent-config.ts
│   ├── agents.transform.ts     # V2 agent-domain transform (pure replay onto ctx.agent.transform)
│   ├── custom-agent-summaries.ts
│   ├── dynamic-agent-prompt-builder.ts
│   ├── env-context.ts
│   ├── model-directives.ts
│   └── types.ts                # AgentName, AgentModelConfig, AgentPromptMetadata
└── index.ts                    # Compat barrel only (definitions + registry + shared)
```

## AGENT MODELS

| Agent | Model | Temp | Fallback Chain | Cost |
|-------|-------|------|----------------|------|
| Morpheus | claude-opus-4-6 (max) | 0.1 | claude-opus-4-6 → claude-sonnet-4-6 | EXPENSIVE |
| Keymaker | claude-opus-4-6 (max) | 0.1 | claude-opus-4-6 → claude-sonnet-4-6 | EXPENSIVE |
| Seraph | claude-opus-4-6 (max) | 0.3 | claude-opus-4-6 → claude-sonnet-4-6 | EXPENSIVE |
| Oracle | claude-opus-4-6 (max) | 0.1 | claude-opus-4-6 → claude-sonnet-4-6 | EXPENSIVE |
| Niobe | claude-sonnet-4-6 | 0.1 | claude-sonnet-4-6 → claude-haiku-4-5 | EXPENSIVE |
| Cipher | claude-opus-4-6 (max) | 0.1 | claude-opus-4-6 → claude-sonnet-4-6 | EXPENSIVE |
| Sentinel | claude-sonnet-4-6 | 0.1 | claude-sonnet-4-6 → claude-opus-4-6 | EXPENSIVE |
| Merovingian | claude-sonnet-4-6 | 0.1 | claude-sonnet-4-6 → claude-opus-4-6 | EXPENSIVE |
| Smith | claude-sonnet-4-6 | 0.1 | claude-sonnet-4-6 → claude-opus-4-6 | EXPENSIVE |
| Construct | claude-sonnet-4-6 | 0.1 | claude-sonnet-4-6 → claude-opus-4-6 | EXPENSIVE |
| Sati | claude-sonnet-4-6 | 0.1 | claude-sonnet-4-6 → claude-opus-4-6 | EXPENSIVE |
| Mouse | per category tier (see `DEFAULT_CATEGORY_MODEL_REQUIREMENTS`) | 0.1 | per category | EXPENSIVE |
| Trinity | claude-haiku-4-5 | 0.1 | claude-haiku-4-5 → claude-sonnet-4-6 | CHEAP |
| Operator | claude-haiku-4-5 | 0.1 | claude-haiku-4-5 → claude-sonnet-4-6 | CHEAP |

## TOOL RESTRICTIONS

An agent receives `task_*` iff `MODE ∈ {primary, all}` and its work is multi-step. The grant is derived from `mode` in `src/plugin/handlers/task-permissions.ts`, never from a name list, and the criterion is one-directional: `mode ∈ {primary, all}` ⇒ granted, never the converse. `Mouse` and the `mouse-*` workers are the documented carve-out (`mode: "subagent"`, tracking-only task permissions — they own the task-store records for delegated work but deny `task` and `subagent` delegation via `tool-config-handler.ts`). Full policy in `docs/internals/task-storage.md` §3.5.

| Agent | Mode | Denied | Allowed |
|-------|------|--------|---------|
| Merovingian | subagent | edit, task, subagent, execute, opencode_api | Read-only consultation (static permissions) |
| Operator | subagent | edit, task, subagent, opencode_api | execute, webfetch (Code Mode web), research tools |
| Seraph | subagent | edit, task, subagent, opencode_api | execute, webfetch (Code Mode web), pre-planning analysis |
| Trinity | subagent | edit, task, subagent, execute, opencode_api | Search tools only |
| Oracle | all | edit, opencode_api | execute, webfetch, plan_create/plan_update (plan writes) |
| Smith | subagent | edit, task, subagent (`execute` via tool-config override; definition byte-frozen) | Read-only pre-execution review |
| Construct | subagent | all except `read`, `document_to_markdown`, `subagent` | Vision-only |
| Mouse | subagent | task, subagent (`task_*` permitted) | `task_*` — owns its delegated task records |
| Niobe | primary | — (task permitted) | `task_*`, teammate, opencode_api — orchestration only |
| Sentinel | all | edit, task, subagent, execute, opencode_api (`task_*` tracking allowed) | Read-only security auditing |
| Cipher | all | — (opencode_api baseline denied) | `task_*`, teammate — delegates per target language |
| Keymaker | primary | — (opencode_api allowed) | `task_*`, teammate |

## THINKING / REASONING

| Agent | Claude | GPT |
|-------|--------|-----|
| Morpheus | 8000 budget tokens | reasoningEffort: "medium" |
| Keymaker | — | reasoningEffort: "medium" |
| Oracle | — (no thinking config) | — |
| Seraph | 12000 budget tokens | — |
| Smith | 8000 budget tokens | reasoningEffort: "medium" |
| Sentinel | 8000 budget tokens | reasoningEffort: "medium" |
| Mouse | 32k budget tokens | reasoningEffort: "medium" |

## HOW TO ADD

1. Create `src/agents/definitions/my-agent.ts` (or `src/agents/definitions/my-agent/` for multi-file) exporting factory + metadata; re-export from `src/agents/definitions/index.ts`
2. Add to `agentSources` **and** the metadata map in `src/agents/registry/index.ts`
3. Re-export from `src/agents/index.ts`; add the name to `AgentName` in `src/agents/shared/types.ts`
4. Add the name to `BuiltinAgentNameSchema` in `src/config/schema/agent-names.ts`
5. Add the entry to `AgentOverridesSchema` in `src/config/schema/agent-overrides.ts`
6. If the agent needs the pilot tool allowlist, add it to `PILOT_TOOL_ALLOWLIST_AGENTS` in `src/plugin/handlers/agent-tool-allowlist.ts`
7. Add the name to `src/hooks/runtime-fallback/agent-resolver.ts`
8. Add static permission rules (e.g. `denyActions`) in the agent definition
9. Add model requirements in `src/shared/model/model-requirements.ts`
10. Add the display name in `src/shared/agent/agent-display-names.ts`

## KEY PATTERNS

- **Factory**: `createXXXAgent(model): AgentConfig`
- **Metadata**: `XXX_PROMPT_METADATA` with category, cost, triggers
- **Model-specific prompts**: Niobe, Mouse have GPT vs Claude variants
- **Dynamic prompts**: Morpheus, Keymaker use `dynamic-agent-prompt-builder.ts` to inject available tools/skills/categories

## ANTI-PATTERNS

- **Trust agent self-reports**: NEVER — always verify outputs
- **High temperature**: Don't use >0.3 for code agents
- **Sequential calls**: fire independent children in one turn — every child is async and the parent absorbs its completion message (there is no `background` argument; `applySubagentPolicy` strips it).
- **Oracle writing code**: Planner only — never implements
