# Skills

> **Audience:** User

Skills are reusable instruction modules. Matrixx ships 71 built-in skills in 7 categories, and you can add your own as `SKILL.md` folders. A skill is a template, not code: when a skill loads, its instructions are injected into an agent's prompt, so the agent gains domain knowledge without gaining tools. Loading is lazy. Templates resolve on first use through `createBuiltinSkills()` in `src/skills/loader/factories.ts`, so an unused skill costs nothing.

## Quick reference

| Category | Count | Skills |
|----------|-------|--------|
| bdd | 4 | `bdd-backend`, `bdd-contract`, `bdd-frontend`, `bdd-tests` |
| core | 22 | `playwright`, `agent-browser`, `playwright-cli`, `dev-browser`, `docker-master`, `git-master`, `document-reader`, `matrixx-self-config`, `python-asyncio`, `quality-gate`, `remove-ai-slops`, `resilience-error-taxonomy`, `resilience-failure-hunting`, `review-work`, `rp-research`, `silent-failure-detection`, `software-dev`, `systematic-debugging`, `tdd-enforcer`, `telegram-bot`, `bug-fixing`, `bug-hunting` |
| dsl | 11 | `dsl-core`, `dsl-grammar`, `dsl-codegen`, `dsl-metamodel`, `dsl-tooling`, `dsl-textx-ecosystem`, `dsl-pyecore-advanced`, `dsl-model-transformation`, `dsl-testing`, `dsl-validation`, `dsl-composition` |
| frontend | 8 | `react-nextjs-patterns`, `svelte-sveltekit-patterns`, `frontend-a11y`, `frontend-perf`, `frontend-state-data`, `frontend-testing`, `frontend-build-tooling`, `frontend-ui-ux` |
| market-data | 10 | `ccxt-rest`, `ccxt-pro-websockets`, `market-data-bus`, `market-data-architecture`, `market-data-robustness-review`, `crypto-market-structure`, `time-series-fundamentals`, `influxdb-timeseries`, `grafana-dashboards`, `data-quality-observability` |
| security | 9 | `security-core`, `security-secrets`, `security-sast`, `security-dast`, `security-dependencies`, `security-api`, `security-audit`, `security-crypto`, `security-infra` |
| zeromq | 7 | `zeromq-core`, `zeromq-sockets-patterns`, `zeromq-advanced-reqrep`, `zeromq-reliability`, `zeromq-pubsub`, `zeromq-architecture`, `zeromq-frameworks` |

Total: 71 built-ins.

## How skills load

There are three injection paths:

1. **Attached to an agent at build time.** Some agents ship with skills baked in. Cipher carries all 11 `dsl-*` skills, sentinel all 9 `security-*` skills, sati its 8 frontend and browser skills, and merovingian `market-data-robustness-review` plus `resilience-failure-hunting`.
2. **Attached during delegation.** Pass `load_skills` on a `subagent` call. This is how mouse workers pick up domain knowledge for a single task. Resolved templates are wrapped in `<matrixx-skill-content>...</matrixx-skill-content>` (`wrapSkillContent` in `src/shared/subagent/skill-block.ts`) before prepending; `input-secret-guard` scans these leading skill blocks blocklist-only, while the remaining user text gets the full scan and unclosed or non-leading markers receive no exemption (full scan as user text).
3. **Loaded through the `skill` tool at runtime.** An agent can pull an additional skill when the job calls for it.

Browser skills (`playwright`, `agent-browser`, `playwright-cli`, `dev-browser`) resolve through the configured browser provider. Every other skill resolves through a lazy template wrapper, which keeps memory use flat until a skill is actually used.

## Built-in categories

Glosses below come from skill names and source notes. Each skill's full prompt is the source of truth; the glosses just help you pick a load list.

### bdd (4)

| Skill | Covers |
|-------|--------|
| `bdd-backend` | Backend side of the BDD pipeline |
| `bdd-contract` | BDD contract generation from Gherkin files |
| `bdd-frontend` | Frontend side of the BDD pipeline |
| `bdd-tests` | Test generation for the BDD pipeline |

The BDD skills back the `/bdd-pipeline` flow. They are usually injected into pipeline subagents rather than loaded by hand.

### core (22)

| Group | Skills |
|-------|--------|
| Browser | `playwright`, `agent-browser`, `playwright-cli`, `dev-browser` |
| Dev workflow | `software-dev`, `bug-fixing`, `bug-hunting`, `systematic-debugging`, `tdd-enforcer`, `quality-gate`, `review-work`, `git-master`, `docker-master`, `python-asyncio` |
| Resilience | `resilience-error-taxonomy`, `resilience-failure-hunting`, `silent-failure-detection` |
| Utility | `document-reader`, `remove-ai-slops`, `matrixx-self-config`, `telegram-bot`, `rp-research` |

Notes on three of them:

- `document-reader` converts documents to Markdown with the native `document_to_markdown` tool: filesystem paths only, workspace-contained unless `tool_gating.documents_extra_roots` lists more roots, converted in-process by the built-in TypeScript backend (`.epub` additionally needs `uvx`).
- `remove-ai-slops` detects and removes AI-generated code smells across seven categories.
- `matrixx-self-config` tunes Matrixx itself. It is opt-in; see [The matrixx-self-config skill](#the-matrixx-self-config-skill).

### dsl (11)

| Group | Skills |
|-------|--------|
| Foundations | `dsl-core`, `dsl-grammar`, `dsl-tooling` |
| Modeling | `dsl-metamodel`, `dsl-pyecore-advanced`, `dsl-model-transformation` |
| Generation | `dsl-codegen`, `dsl-composition` |
| Quality | `dsl-testing`, `dsl-validation` |
| Ecosystem | `dsl-textx-ecosystem` |

Cipher loads all 11 by default. Any other agent can take a subset through `load_skills`, which is the usual way to run focused DSL work on a cheap worker.

### frontend (8)

| Group | Skills |
|-------|--------|
| Framework patterns | `react-nextjs-patterns`, `svelte-sveltekit-patterns` |
| Cross-cutting | `frontend-a11y`, `frontend-perf`, `frontend-testing`, `frontend-state-data`, `frontend-build-tooling` |
| Design | `frontend-ui-ux` |

Sati attaches 7 of these 8 by default (all except `frontend-ui-ux`), plus the `playwright` browser skill. The `skill` tool can pull `frontend-ui-ux` when a design-heavy task calls for it.

### market-data (10)

| Group | Skills |
|-------|--------|
| Connectivity | `ccxt-rest`, `ccxt-pro-websockets` |
| Architecture | `market-data-bus`, `market-data-architecture`, `market-data-robustness-review` |
| Domain | `crypto-market-structure`, `time-series-fundamentals` |
| Storage and dashboards | `influxdb-timeseries`, `grafana-dashboards` |
| Quality | `data-quality-observability` |

`market-data-robustness-review` is also attached to merovingian, the read-only consultant, for pipeline review work.

### security (9)

| Skill | Domain |
|-------|--------|
| `security-core` | Core concepts and vocabulary |
| `security-secrets` | Secret detection and handling |
| `security-sast` | Static analysis |
| `security-dast` | Dynamic analysis |
| `security-dependencies` | Dependency and CVE auditing |
| `security-api` | API security review |
| `security-crypto` | Cryptographic analysis |
| `security-infra` | Infrastructure hardening |
| `security-audit` | Single-procedure 6-phase full audit workflow (hunter/verifier split, static evidence only; no live DAST — live DAST is explicit-only) |

Sentinel attaches all 9 by default and pairs them with its read-only invariant.

### zeromq (7)

| Group | Skills |
|-------|--------|
| Foundations | `zeromq-core`, `zeromq-sockets-patterns` |
| Patterns | `zeromq-advanced-reqrep`, `zeromq-pubsub` |
| Reliability | `zeromq-reliability` |
| Design | `zeromq-architecture` |
| Ecosystem | `zeromq-frameworks` |

## Custom skills

Add a skill by creating a folder with a `SKILL.md` file inside it:

- Project scope: `.opencode/skills/<name>/SKILL.md`
- User scope: `~/.config/opencode/skills/<name>/SKILL.md`

Project skills apply to one repository. User skills apply everywhere you run OpenCode.

Example, `.opencode/skills/my-skill/SKILL.md`:

```markdown
---
name: my-skill
description: My special custom skill
---

# My Skill

Step-by-step instructions for the agent go here.
```

The frontmatter carries the `name` and `description`. The body is the prompt content injected when the skill loads.

## Disabling skills

Use `disabled_skills` in your matrixx config to remove built-ins from the roster:

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",
  "disabled_skills": ["telegram-bot", "rp-research"]
}
```

Disabled skills are filtered out before registration, so nothing can load them, not even an agent that names one directly.

## Configuring skills

The `skills` key in your matrixx config accepts two shapes. The first is a plain list of skill names:

```jsonc
{
  "skills": ["tdd-enforcer", "quality-gate"]
}
```

The second is a config object with three arrays plus per-skill entries:

| Field | Type | Purpose |
|-------|------|---------|
| `sources` | array | Extra skill sources: a path string, or `{ path, recursive, glob }`. |
| `enable` | string[] | Skill names to enable. |
| `disable` | string[] | Skill names to disable. |
| `<name>` | boolean or object | Per-skill entry: `true` to enable, or a full definition. |

A per-skill definition object accepts these fields:

| Field | Purpose |
|-------|---------|
| `description` | Override the description. |
| `template` | Provide the skill template. |
| `from` | Load the skill from another source. |
| `model` | Model binding. |
| `agent` | Agent binding. |
| `subtask` | Run the skill as a subtask. |
| `argument-hint` | Hint for argument completion. |
| `license` | License note. |
| `compatibility` | Compatibility note. |
| `metadata` | Free-form metadata record. |
| `allowed-tools` | Restrict the tools the skill may use. |
| `disable` | Turn this skill off. |

All three disable mechanisms (`disabled_skills`, `skills.disable`, and a per-entry `"disable": true`) filter the same roster, so pick whichever reads best in your config.

Name rules worth knowing:

- `disabled_skills` is validated against `BuiltinSkillNameSchema`, so it accepts built-in names only. To remove a custom skill, delete its folder (or move it out of the sources path).
- Unknown keys inside the `skills` object are treated as per-skill entries, so any skill name works as a key there.
- A per-entry `true` confirms a built-in stays on; it is the shorthand for "no overrides".

## The matrixx-self-config skill

`matrixx-self-config` tunes Matrixx for your setup: agents, models, prompts, custom agents, skills, MCPs, and plugin behavior. It is opt-in and disabled by default. To enable it:

```jsonc
{
  "matrixx_self_config": { "enabled": true }
}
```

Without `enabled: true`, the skill stops immediately and tells you how to turn it on. Proactive suggestions stay off unless you also set `"proactive": true` in the same block.

## Where skills live

| Path | Contents |
|------|----------|
| `src/skills/builtin/<category>/` | The 71 built-in skills across 76 modules (multi-file skills live in subdirectories; `playwright.ts` exports two skills) |
| `src/skills/builtin/index.ts` | Type-level re-exports |
| `src/skills/loader/factories.ts` | `createBuiltinSkills()`, lazy loading, and disabled-skill filtering |
| `src/config/schema/skills.ts` | `SkillsConfigSchema` and the per-skill definition |
| `src/config/schema/agent-names.ts` | The 71 valid names in `BuiltinSkillNameSchema` |
| `.opencode/skills/` | Your project skills |
| `~/.config/opencode/skills/` | Your user skills |

## Examples

### Load skills during delegation

```text
subagent(agent="mouse-source", load_skills=["dsl-core", "dsl-grammar"])
```

A few ready-made combinations:

```text
subagent(agent="mouse-source", load_skills=["dsl-core", "dsl-codegen"])
subagent(agent="mouse-source", load_skills=["dsl-metamodel", "dsl-textx-ecosystem"])
subagent(agent="mouse-source", load_skills=["dsl-testing", "dsl-validation"])
```

Keep `load_skills` minimal. Every attached skill adds prompt content, and a focused load beats a kitchen sink.

### Enable, disable, and add skills in one block

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",
  "skills": {
    "sources": [
      ".opencode/skills",
      { "path": "skills/shared", "recursive": true, "glob": "**/SKILL.md" }
    ],
    "enable": ["tdd-enforcer", "quality-gate"],
    "disable": ["telegram-bot"],
    "bug-fixing": true,
    "docker-master": { "description": "Container work for our self-hosted stack" }
  }
}
```

This one block registers an extra source directory, enables two skills, disables one, confirms a built-in, and overrides another's description.

### Wire a custom skill into delegation

First the skill, `.opencode/skills/commit-style/SKILL.md`:

```markdown
---
name: commit-style
description: House rules for commit messages in this repo
---

# Commit style

Write commit subjects in the imperative mood, under 50 characters.
Reference the issue number in the body when one exists.
```

Then load it on the worker that needs it:

```text
subagent(
  agent="mouse-bullet-time",
  load_skills=["commit-style"],
  description="Commit current changes",
  prompt="Commit current changes."
)
```

Custom names and built-in names work the same way in `load_skills`.

## Related

- [Agents](agents.md): which agents carry which skills, and `load_skills`
- [Skill Packs](../guides/skill-packs.md): curated skill bundles
- [Tools](tools.md): tool catalog and policy
- [Commands](commands.md): built-in slash commands
- [Configuration](configuration.md): full configuration reference
- [Overview](../getting-started/overview.md): what Matrixx installs
