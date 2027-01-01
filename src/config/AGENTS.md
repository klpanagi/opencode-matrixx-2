# CONFIG KNOWLEDGE BASE

## OVERVIEW

Zod schema definitions for plugin configuration. Schema component files composing `MatrixxConfigSchema` with multi-level inheritance and JSONC support.

## STRUCTURE
```
config/
├── schema/                    # ~40 schema component files
│   ├── matrixx-config.ts         # Root schema composition
│   ├── agent-names.ts         # BuiltinAgentNameSchema (21 names: 13 core + 8 mouse-*), BuiltinSkillNameSchema (71 skills)
│   ├── agent-overrides.ts     # AgentOverrideConfigSchema (model, variant, temp, thinking...)
│   ├── agent-definitions.ts
│   ├── assembly.ts
│   ├── babysitting.ts
│   ├── background-task.ts     # BackgroundTaskConfigSchema
│   ├── browser-automation.ts  # BrowserAutomationConfigSchema
│   ├── categories.ts          # 8 categories: construct, source, rabbit-hole, glitch, bullet-time, blue-pill, the-one, transmission
│   ├── commands.ts            # BuiltinCommandNameSchema (25 commands)
│   ├── comment-checker.ts     # CommentCheckerConfigSchema
│   ├── context-mode.ts
│   ├── dcp.ts
│   ├── experimental.ts        # ExperimentalConfigSchema
│   ├── headroom.ts
│   ├── hooks.ts               # HookNameSchema (58 enum + 12 retained no-op literals + 1 alias = 71 accepted; 52 hook dirs + 9 loose hook .ts + index.ts on disk)
│   ├── agents-file.ts         # AGENTS.md injection config
│   ├── background-task-deprecation.ts
│   ├── effort.ts
│   ├── matrixx-self-config.ts
│   ├── internal/
│   ├── knowledge.ts
│   ├── matrix-loop.ts          # MatrixLoopConfigSchema
│   ├── memory.ts
│   ├── model-config.ts
│   ├── model-presets.ts
│   ├── morpheus.ts            # MorpheusConfigSchema
│   ├── morpheus-agent.ts      # MorpheusAgentConfigSchema
│   ├── notification.ts        # NotificationConfigSchema
│   ├── plans.ts
│   ├── process.ts              # ProcessConfigSchema (definition_of_done, verification_ledger, verify_gate, strict_gates)
│   ├── rtk.ts
│   ├── runtime-fallback.ts
│   ├── security.ts
│   ├── skills.ts              # SkillsConfigSchema
│   ├── software-dev-gating.ts
│   ├── tasks.ts
│   ├── task.ts
│   ├── tdd-enforcer.ts
│   ├── tmux.ts                # TmuxConfigSchema, TmuxLayoutSchema
│   └── tool-policy.ts
├── schema.ts                  # Barrel export
├── index.ts                   # Barrel export
├── migrations/
└── preset-applier.ts
```

(Tests mirror under `tests/config/` — never co-located `*.test.ts` in `src/`.)

## ROOT SCHEMA

`MatrixxConfigSchema` composes: `$schema`, `global_model`, `model_presets`, `tasks` (unconditional; `enabled` is retained-deprecated and ignored), `default_run_agent`, `auto_update`, `disabled_{mcps,agents,skills,hooks,commands,tools}`, `agents` (13 core + 8 mouse-*), `categories` (8), `skills`, `knowledge`, `tdd_enforcer`, `softwareDevEnforcement`, `assembly`, `security`, `tool_gating`, `matrixx_self_config`, `memory`, `headroom`, `context_mode`, `rtk`, `morpheus`, `morpheus_agent`, `matrix_loop`, `background_task`, `babysitting`, `notification`, `plans`, `process`, `browser_automation_engine`, `tmux`, `dcp`, `modelRequirements`, `complexityDowngrades`, `_migrations`

## CONFIGURATION HIERARCHY

Project (`.opencode/matrixx.json` or `.opencode/matrixx.jsonc`) → User (`~/.config/opencode/matrixx.json` or `matrixx.jsonc`; `resolveConfigPath` in `plugin-config.ts` detects both extensions, the CLI setup wizard writes `matrixx.jsonc`) → Defaults — both JSONC (`src/shared/text/jsonc-parser.ts`, comments + trailing commas). Old agent, hook, skill, and command names auto-migrate via `shared/migration/`; the 14 retired hook names map to `null` there (`HOOK_NAME_MAP` in `src/shared/migration/hook-names.ts`) so existing `disabled_hooks` lists keep loading, and retired skill/command names (`security-review`, `quality-assurance`) are stripped with a log via `shared/migration/retired-names.ts` (`RETIRED_SKILL_NAMES` / `RETIRED_COMMAND_NAMES`). `new_task_system_enabled` and `experimental.task_system` still parse but are ignored, with a one-time deprecation warning.

## AGENT OVERRIDE FIELDS

`model`, `variant`, `category`, `skills`, `request`, `system`, `system_append`, `disabled`, `steps`, `permissions`, `description`, `mode`, `color`, `fallbackChain`

## AFTER SCHEMA CHANGES

Run `bun run build:schema` to regenerate both `dist/matrixx.schema.json` and the tracked `assets/matrixx.schema.json`
