<div align="center">

# Matrixx

**A multi-model agent team for [OpenCode](https://opencode.ai/docs).**

<img src=".github/assets/matrixx_thematic.png" alt="Matrixx — one orchestrator commanding a team of specialist agents for OpenCode" width="100%" />

[![npm](https://img.shields.io/npm/v/opencode-matrixx-v2.svg)](https://www.npmjs.com/package/opencode-matrixx-v2)
[![License: SUL-1.0](https://img.shields.io/badge/license-SUL--1.0-blue.svg)](LICENSE.md)
[![Built for OpenCode](https://img.shields.io/badge/built_for-OpenCode-black.svg)](https://opencode.ai/docs)

[Documentation](docs/README.md) · [Quick start](docs/getting-started/installation.md) · [Reference](docs/reference/agents.md) · [Guides](docs/guides/orchestration.md)

</div>

---

## What is Matrixx?

Matrixx turns OpenCode into a coordinated team instead of a single agent. An orchestrator plans the work, then delegates to specialists — planning, implementation, security review, frontend, research, code search — each with its own model, prompt, and tools.

It is a plugin. Install it and OpenCode gains 21 agents, 72 skills, 26 commands, 32 tool suites, persistent tasks, and a layered context budget.

> Requires OpenCode v2 and Bun 1.4 or newer.

## Install

macOS and Linux, one command:

```bash
curl -LsSf https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/install.sh | bash
```

Or install with Bun directly:

```bash
bunx opencode-matrixx-v2 install   # interactive setup
bunx opencode-matrixx-v2 doctor    # no FAIL = good
opencode auth login                # connect at least one provider
```

Then open OpenCode. Matrixx activates automatically. Flags, Windows commands, local development, and troubleshooting are in [Install Matrixx](docs/install.md). Optional dependencies and their setup are documented in [External dependencies](docs/getting-started/external-dependencies.md).

## Why Matrixx

- **Right model, right role.** Planning, implementation, security, and UI work need different strengths. Route each to a different provider or model.
- **Real parallelism.** Subagents explore, review, and audit while implementation continues.
- **Work survives interruption.** Tasks are file-backed and persist across `/clear`, compaction, and restarts.
- **Deterministic edits.** LSP and AST-Grep tools replace regex guesswork for refactors.
- **Quality is built in.** TDD/BDD enforcement, review agents, and security guards ship enabled.
- **Context economics.** Five complementary layers keep large output out of the window instead of re-reading history.

## How it works

```
You ──▶ Morpheus (orchestrator)
          ├─ Oracle / Seraph / Smith   plan and review
          ├─ Keymaker / Mouse workers  implement
          ├─ Sentinel                  audit security
          └─ Operator / Trinity        research and search
                     │
                     ▼
        Tasks · Hooks · Skills · Context
```

## Two ways to work

| Mode | How | Best for |
|---|---|---|
| **Redpill** | Add `redpill` (or `rp`) to any prompt | Fast, autonomous execution |
| **Oracle → `/start-work`** | Plan with Oracle, then run the plan with Niobe | Multi-step, production, multi-day work |

```text
rp add authentication to my Next.js app
```

## What's in the box

| Component | Count | Explore |
|---|---|---|
| Agents | 21 | [Agents reference](docs/reference/agents.md) |
| Skills | 72 | [Skills reference](docs/reference/skills.md) |
| Commands | 26 | [Commands reference](docs/reference/commands.md) |
| Tool suites | 32 | [Tools reference](docs/reference/tools.md) |
| Lifecycle hooks | 59 | [Hooks reference](docs/reference/hooks.md) |
| Built-in MCPs | 2 | [MCPs reference](docs/reference/mcps.md) |

## Documentation

| Start here | Go deeper |
|---|---|
| [Overview](docs/getting-started/overview.md) | [Orchestration](docs/guides/orchestration.md) |
| [Installation](docs/getting-started/installation.md) | [Configuration](docs/reference/configuration.md) |
| [External dependencies](docs/getting-started/external-dependencies.md) | [Context management](docs/guides/context-management.md) |
| [Full documentation index](docs/README.md) | [Quality: BDD + TDD](docs/guides/quality.md) |

## Trade-offs

- **OpenCode-only.** Matrixx is a plugin, not a standalone agent or IDE.
- **There is a learning curve.** 21 agents and 72 skills take time to master; `redpill` hides most of it.
- **Multiple providers help.** It runs on one, but multi-model routing is the point.
- **Orchestration costs tokens.** Use direct mode for one-line edits.

## License

[SUL-1.0](LICENSE.md)
