# Matrixx Overview

> **Audience:** New user
> **See also:** [Installation](./installation.md) for setup, [Orchestration](../guides/orchestration.md) for how work runs, [CLI](../guides/cli.md) for the command-line tool.

Matrixx is a plugin for [OpenCode](https://opencode.ai/docs) that turns a single coding agent into a coordinated team. You get a main orchestrator, a roster of specialists, and a layer of small workers underneath, all sharing one task list, one plan format, and one context budget. The package is `opencode-matrixx-v2`; this page explains the mental model and the two ways to run it.

---

## The 60-Second Version

Pick one of two modes:

| Mode | How to trigger it | Best for |
|------|-------------------|----------|
| **Redpill** | Put `redpill` (or `rp`) anywhere in your prompt | "Just do it" work: features, fixes, chores |
| **Planned work** | Switch to Oracle, describe the work, then run `/start-work` | Large or critical work you want a plan and a trail for |

That is the whole learning curve. Everything below fills in the details.

---

## What Matrixx Does for You

- **Build features from descriptions.** Tell the agent what you want. It explores your codebase, makes a plan, writes the code, and verifies the result before calling it done.
- **Debug and fix issues.** Paste an error or describe a bug. The team analyzes the code, locates the cause, and implements a fix with diagnostics and tests.
- **Navigate any codebase.** Ask questions about structure, patterns, or history. Dedicated search agents answer from the actual source, not guesses.
- **Automate chores.** Lint sweeps, merge conflicts, release notes, dependency upgrades: single-prompt tasks with verification built in.

The surface stays OpenCode. You keep your editor, your `opencode` CLI, and your existing config; Matrixx adds the team on top.

---

## The Three-Tier Team

Matrixx organizes its 22 agents into three tiers. The full roster, with per-agent details, lives in the [Agents reference](../reference/agents.md); the table below is the map, not the catalog.

| Tier | Who sits here | What they do |
|------|---------------|--------------|
| **Orchestrator** | Morpheus (default), Niobe (plan execution) | Talk to you, decompose work, delegate, verify results |
| **Specialists** | Oracle (planner), Keymaker, Cipher, Sati, Analyst, Operator, Trinity, Construct, Sentinel, Smith, Seraph, Merovingian, and the others | Deep, focused work: planning, research, DSLs, frontend, security review |
| **Substrate** | The 8 `mouse-*` workers | Small, single-concern execution tasks |

You normally speak only to the top tier. Morpheus routes work down the tiers, and the specialists report back. Skills (72 of them across 7 categories) and slash commands (26) extend the same roster; see the [Skills reference](../reference/skills.md) and [Commands reference](../reference/commands.md).

---

## Two Ways to Work

### Option 1: Redpill Mode (Quick Work)

Include **`redpill`** or **`rp`** as a word in your prompt:

```
rp add authentication to my Next.js app
```

The keyword detector matches `redpill` or `rp` in your message and injects a working doctrine into the session. The agent then:

1. Explores your codebase to learn the existing patterns
2. Researches anything uncertain through the specialist agents
3. Implements the change following your conventions
4. Verifies with diagnostics and tests
5. Keeps going until the task is complete

This is the "just do it" mode. You do not structure anything; the agent explores, plans, and executes on its own. The doctrine it loads demands evidence over assertion, so the agent is pushed to verify rather than claim.

For the full text of that doctrine, see the [Redpill manifesto](../doctrine/redpill-manifesto.md).

### Option 2: Oracle Mode (Planned Work)

For complex or critical tasks, switch to the Oracle agent (in the OpenCode TUI, cycle agents with **Tab**) and describe the work.

**How it works:**

1. **Oracle interviews you.** It gathers requirements through a structured interview and researches your codebase before writing anything down.
2. **Oracle generates a plan.** The plan lands in `.matrixx/plans/` as a Markdown file with tasks, acceptance criteria, and guardrails. Optionally, Smith reviews the plan for gaps before anything runs.
3. **Run `/start-work`.** Niobe, the master orchestrator, takes over:
   - Distributes plan tasks to specialized sub-agents
   - Verifies each task completion independently
   - Accumulates learnings across tasks
   - Tracks progress across sessions, so you can resume anytime

**When to use Oracle instead of redpill:**

- Multi-day or multi-session projects
- Critical production changes
- Refactors spanning many files
- When you want a documented decision trail you can audit later

### Which Mode Should I Use?

| Situation | Use |
|-----------|-----|
| "Fix this bug" / "Add this endpoint" | Redpill |
| "Clean up all the lint errors" | Redpill |
| You already know exactly what you want | Redpill |
| Requirements are fuzzy and the blast radius is large | Oracle |
| The work will span days or many sessions | Oracle |
| You need a plan document to review or share | Oracle |

You can mix them: plan a feature with Oracle once, then fire off redpill prompts for the small pieces that follow.

---

## One Rule Worth Memorizing

**Do not run Niobe without `/start-work`.**

Niobe is the execution orchestrator. It is designed to drive a plan created by Oracle. Running it on a bare prompt skips the planning layer and produces unpredictable behavior.

The correct planned-work loop:

```
1. Tab → switch to Oracle
2. Describe the work → Oracle interviews you
3. Confirm the plan → review .matrixx/plans/*.md
4. Run /start-work → Niobe executes
```

Oracle and Niobe are a pair. Use them together or not at all.

---

## Models and Configuration

Matrixx assigns a model to each agent and a fallback chain behind it. You rarely need to touch this: the installer asks which providers you have (Claude, ChatGPT, Gemini, Copilot, OpenCode Zen, Z.ai) and writes `~/.config/opencode/matrixx.jsonc` accordingly. At runtime, each agent walks its provider chain until it finds a connected model.

A few facts worth knowing:

- Run `opencode models` to see what is available in your environment.
- You only need to override what you want changed; everything else keeps its chain.
- Mixing providers is normal: a strong model for the orchestrator, a cheap one for substrate workers.

Example `matrixx.jsonc` (your file only needs the keys you want to change):

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",
  "agents": {
    "niobe": { "model": "opencode/kimi-k2.5-free", "variant": "max" },
    "operator": { "model": "zai-coding-plan/glm-4.7" }
  },
  "categories": {
    "bullet-time": { "model": "opencode/ling-3.0-flash-free" }
  }
}
```

Every configuration key, its type, and its default is documented in the [Configuration reference](../reference/configuration.md).

---

## Your First 5 Minutes

Work through this checklist top to bottom:

```bash
# 1. Install and verify
bunx opencode-matrixx-v2 install      # interactive wizard
bunx opencode-matrixx-v2 doctor       # no FAIL lines = healthy
```

```bash
# 2. Authenticate a provider
opencode auth login                   # pick Anthropic, Google, Copilot, ...
```

```bash
# 3. Confirm the skills are visible
matrixx skill list                    # the `matrixx` bin ships with the package
```

Then, inside OpenCode:

```
rp summarize how this repo is structured     ← redpill sanity check
Tab → Oracle: "I want to add a search API"   ← planner sanity check
/start-work                                   ← execute the plan Oracle produced
```

If any step above fails, the [Installation guide](./installation.md) has the exact commands, the `install --no-tui` flags for non-interactive setups, and a troubleshooting table.

---

## What Runs Where: The Optional Extras

Matrixx works with the plain install. A set of optional companions improves specific layers: context persistence (context-mode), context pruning (DCP), repository tooling (RTK), long-context headroom, browser automation, and `uvx` for `.epub` document conversion. Each is checked by `matrixx doctor` under its `integrations` and `tools` categories, and each can be installed later or skipped entirely. See [External dependencies](./external-dependencies.md) for the full list, what each one costs, and how to disable them.

---

## Next steps

- [Installation](./installation.md): prerequisites, install, authentication, verification, CI mode, uninstall
- [External dependencies](./external-dependencies.md): optional companions and how to manage them
- [Orchestration](../guides/orchestration.md): how Morpheus, the specialists, and the workers fit together
- [Tasks and plans](../guides/tasks-and-plans.md): task lists, Oracle plans, and `/start-work` in depth
- [Configuration reference](../reference/configuration.md): every `matrixx.jsonc` key
- [Agents reference](../reference/agents.md): all 22 agents and when to reach for each
- [CLI guide](../guides/cli.md): the `matrixx` binary: `install`, `doctor`, `setup`, `skill`, `skill-pack`
- [Documentation index](../README.md): the full doc tree, including the doctrine pages
