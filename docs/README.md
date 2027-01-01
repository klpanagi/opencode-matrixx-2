# Matrixx Documentation

Matrixx is a multi-model agent orchestration plugin for [OpenCode](https://opencode.ai/docs). It turns a single coding agent into a team of specialists with persistent tasks, lifecycle hooks, skills, and a layered context budget.

This page is the index. Reference pages own the details; this page never duplicates them.

---

## At a glance

Counts below are the canonical numbers for this release. Other pages link here instead of repeating them.

| Component | Count | Reference |
|---|---|---|
| Agents | 21 (13 core + 8 `mouse-*` workers) | [Agents](reference/agents.md) |
| Skills | 71 across 7 categories | [Skills](reference/skills.md) |
| Slash commands | 25 | [Commands](reference/commands.md) |
| Tool directories | 35 (~60 exposed tools) | [Tools](reference/tools.md) |
| Lifecycle hooks | 59 live (71 parseable with deprecated names) | [Hooks](reference/hooks.md) |
| Built-in MCPs | 1 (`context7`) | [MCPs](reference/mcps.md) |
| Configuration keys | ~45 top-level | [Configuration](reference/configuration.md) |

The numbers come from the Zod schemas in `src/config/schema/` and the command/tool registries, not from prose. If a page disagrees with this table, this table wins.

---

## Start here

| Audience | Path |
|---|---|
| **New user** | [Overview](getting-started/overview.md) → [Installation](getting-started/installation.md) → [External dependencies](getting-started/external-dependencies.md) |
| **First multi-agent task** | [Orchestration](guides/orchestration.md) → [Tasks & plans](guides/tasks-and-plans.md) → [Commands](reference/commands.md) |
| **Choosing a model or agent** | [Agents](reference/agents.md) → [Configuration](reference/configuration.md) |
| **Tuning context and cost** | [Context management](guides/context-management.md) → [Configuration](reference/configuration.md) |
| **Quality and security** | [Quality: BDD + TDD](guides/quality.md) → [Debugging](guides/debugging.md) → [Agents](reference/agents.md) (`sentinel`) |
| **Contributing to Matrixx** | [Task storage](internals/task-storage.md) → [Hook architecture](internals/hooks-architecture.md) → [Subagent runtime](internals/subagent-runtime.md) |

---

## Getting started

| Page | What you get |
|---|---|
| [Overview](getting-started/overview.md) | What Matrixx is, the three-tier mental model, and the two ways to work |
| [Installation](getting-started/installation.md) | Prerequisites, install, authentication, verification, CI mode, uninstall |
| [External dependencies](getting-started/external-dependencies.md) | context-mode, DCP, RTK, Headroom, memory backends, `uvx`, tmux, browser automation — install, verify, disable |

## Reference

| Page | What you get |
|---|---|
| [Agents](reference/agents.md) | All 21 agents: role, mode, temperature, attached skills, and when to delegate |
| [Skills](reference/skills.md) | All 71 skills by category, lazy loading, custom `SKILL.md` |
| [Tools](reference/tools.md) | Every custom tool, its exposed name, and when it is registered |
| [MCPs](reference/mcps.md) | `context7`: configuration and verification |
| [Commands](reference/commands.md) | All 25 slash commands with arguments and examples |
| [Hooks](reference/hooks.md) | What each lifecycle hook does and how to disable it |
| [Configuration](reference/configuration.md) | Every `matrixx.jsonc` key: type, default, effect |

## Guides

| Page | What you get |
|---|---|
| [Orchestration](guides/orchestration.md) | How planning, execution, and workers fit together; categories and subagents |
| [Tasks & plans](guides/tasks-and-plans.md) | Task lists, Oracle plans, `/start-work`, handoff, and notepads |
| [Quality](guides/quality.md) | The BDD pipeline and TDD enforcement, with worked examples |
| [Context management](guides/context-management.md) | The L0–L4 context stack and how the layers cooperate |
| [Debugging](guides/debugging.md) | `/bug-hunt` and `/bug-fix`: evidence-graded discovery and candidate patches |
| [Knowledge hub](guides/knowledge-hub.md) | Routing an external corpus into agent context |
| [Code graph](guides/code-graph.md) | Opt-in persistent code knowledge graph: tree-sitter index, BM25 search |
| [Skill packs](guides/skill-packs.md) | Installing optional Python-backed skill packs |
| [CLI](guides/cli.md) | The `matrixx` binary: `install`, `doctor`, `setup`, `skill`, `skill-pack` |

## Internals

| Page | Audience | What you get |
|---|---|---|
| [Task storage](internals/task-storage.md) | Contributors | `.matrixx/tasks/` schema, atomic writes, locking, lifecycle |
| [Hook architecture](internals/hooks-architecture.md) | Contributors | Registration tiers, dispatch order, performance model |
| [Subagent runtime](internals/subagent-runtime.md) | Contributors | Native subagent policy, depth limits, session control |

## Doctrine

The Redpill doctrine explains the philosophy behind Matrixx's default operating mode. It is optional reading and not required to use the plugin.

| Page | What you get |
|---|---|
| [Redpill manifesto](doctrine/redpill-manifesto.md) | The four values, twelve principles, and protocol |
| [Redpill evidence](doctrine/redpill-sources.md) | Graded evidence map behind each principle |
| [Redpill for software](doctrine/redpill-domain-software.md) | Software-engineering calibration of the doctrine |

---

## House rules for these docs

- **Links, not duplicates.** One page owns each topic; everything else links to it.
- **Counts live in one place.** This index is the canonical count table.
- **Every reference page has runnable examples.** A table without a copy-paste snippet is incomplete.
- **No page over ~500 lines.** Split by concept instead of growing a file.
- **JSONC examples must parse.** Schema URL is `https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json`.
