# BUILT-IN SKILLS KNOWLEDGE BASE

## OVERVIEW

71 specialized skills (76 modules; `playwright.ts` exports two browser skills) — 69 exposed under the default browser provider — loaded into every Matrixx session. Each skill bundles domain expertise, optional MCPs, and (sometimes) a custom model/agent assignment.

| Scope | Count | Source |
|------|-------|--------|
| **Built-in (this dir)** | 71 (76 modules) | `src/skills/builtin/<category>/*.ts` |
| Opencode-project (`.opencode/skills/`) | varies | per-project |
| Opencode-user (`~/.config/opencode/skills/`) | varies | per-user |
| Claude Code compat (`.claude/skills/`) | varies | per-project |
| Claude Code user (`~/.claude/skills/`) | varies | per-user |

## STRUCTURE

```
skills/
├── index.ts                      # Type-level barrel (runtime loads via loader/factories)
├── loader/                       # Runtime loading layer (factories + helpers)
│   ├── factories.ts              # createBuiltinSkills() factory + skillFactories table
│   ├── lazy-skill-helper.ts      # createLazyTemplateSkill (lazy template getter)
│   ├── skills.transform.ts       # registerSkillTransform: pure replay onto ctx.skill.transform
│   ├── types.ts                  # BuiltinSkill interface
│   ├── schemas/                  # Zod schemas (security-audit, audits-store, bug-hunt, bug-hunt-store, bug-fix, bug-fix-store)
│   └── index.ts                  # Loader barrel (explicit named re-exports)
├── builtin/                      # 71 skills, 76 modules, across 7 category dirs (export Skill objects)
│   ├── bdd/                      # 4 skills (bdd-backend, bdd-contract, bdd-frontend, bdd-tests)
│   ├── core/                     # 22 skills, 30 TS files incl. index (19 top-level skill files + docker-master/ 5 + git-master/ 5 + index.ts; playwright.ts exports 2: playwright + agent-browser)
│   │                             # git-master, docker-master, dev-browser, tdd-enforcer, quality-gate,
│   │                             # software-dev, review-work, matrixx-self-config, rp-research, bug-hunting, bug-fixing, ...
│   ├── dsl/                      # 11 skills (dsl-core, dsl-grammar, dsl-codegen, dsl-metamodel, ...)
│   ├── frontend/                 # 8 skills (frontend-ui-ux, frontend-a11y, frontend-perf, ...)
│   ├── market-data/              # 10 skills (ccxt-rest, ccxt-pro-websockets, market-data-bus, ...)
│   ├── security/                 # 9 skills (security-core, security-api, security-audit, ...)
│   ├── zeromq/                   # 7 skills (zeromq-core, zeromq-pubsub, zeromq-reliability, ...)
│   └── index.ts                  # Type-level barrel re-exports (NOT runtime loading)
└── ...
```

### Category folder map

| Category dir | Skills | Files | Notes |
|--------------|--------|-------|-------|
| `skills/builtin/bdd/` | 4 | 4 + `index.ts` | BDD workflow skills |
| `skills/builtin/core/` | 22 | 19 top-level skill files + `docker-master/` (5) + `git-master/` (5) + `index.ts` = 30 TS files | Cross-cutting skills; `playwright.ts` exports both `playwrightSkill` and `agentBrowserSkill` |
| `skills/builtin/dsl/` | 11 | 11 + `index.ts` | DSL design/implementation skills |
| `skills/builtin/frontend/` | 8 | 8 + `index.ts` | Frontend framework/pattern skills |
| `skills/builtin/market-data/` | 10 | 10 + `index.ts` | Market-data pipeline skills |
| `skills/builtin/security/` | 9 | 9 + `index.ts` | Security review/audit skills |
| `skills/builtin/zeromq/` | 7 | 7 + `index.ts` | ZeroMQ messaging skills |
| **Total** | **71** | **76 non-index + 10 `index.ts` (86 `.ts` in `builtin/`; 106 `.ts` in `skills/` incl. `loader/`)** | |

Each category dir has an `index.ts` that re-exports its skill objects (e.g. `export { bddBackendSkill, BDD_BACKEND_SKILL_NAME } from "./bdd-backend"`). The root `skills/index.ts` re-exports everything for type-level access only — runtime template loading goes through `createBuiltinSkills()`, never through direct imports.

## LOADER SEMANTICS

### 1. Eager browser skill (`BROWSER_SKILL_NAMES` + `browserProvider`)

`src/skills/loader/factories.ts`:

```typescript
const BROWSER_SKILL_NAMES = new Set(["playwright", "agent-browser", "playwright-cli"])
```

`createBuiltinSkills({ browserProvider })` resolves exactly ONE browser skill **eagerly** (small, always needed for the skill-context filter at init):

- `browserProvider === "agent-browser"` → `"agent-browser"`
- `browserProvider === "playwright-cli"` → `"playwright-cli"`
- default (`"playwright"`) → `"playwright"`

Schema: `BrowserAutomationProviderSchema` in `src/config/schema/browser-automation.ts`. The two non-selected browser skills are **excluded entirely** (never constructed, never lazy-wrapped).

### 2. Lazy non-browser skills (`createLazyTemplateSkill`)

All other skills resolve through `createLazyTemplateSkill(name, skillFactory, cacheKey?)` in `lazy-skill-helper.ts`:

- **Pattern:** `Object.defineProperty` self-destructing getter on `.template`
- **Cache:** module-level `Map<string, CachedSkill>` keyed by the skill name, or `name::dodFingerprint` for DoD-dependent skills (`quality-gate`, `bdd-*`) so a changed process config re-resolves their template
- **Behavior:** first `.template` access invokes the factory, caches result, replaces getter with a data property; subsequent accesses use the data property (no getter overhead)
- **`description` is also deferred** — calling the factory eagerly to populate it would defeat laziness
- **Transparent:** zero API break, no config flag, no behavioral difference

The single skill registry is `skillFactories: Record<string, (processConfig?) => BuiltinSkill>`: it holds lazy `require()` factories returning the skill objects (loaded on first template access via the lazy getter), and its DoD-dependent entries (`quality-gate`, `bdd-*`) are factories receiving `processConfig`, flagged by an internal name lookup inside `createBuiltinSkills` rather than a separate registry. Construction stays allocation-only.

### 3. `disabledSkills` filter

```typescript
interface CreateBuiltinSkillsOptions {
  browserProvider?: BrowserAutomationProvider;
  disabledSkills?: Set<string>;
  process?: ProcessConfigInput | null;
}
```

`createBuiltinSkills` is called at plugin setup with the active process config (`pluginConfig.process` in `src/plugin/tool/skill-context.ts`). Precedence for `process`: an explicit `process` argument wins; explicit `null` means the built-in schema defaults in `src/config/schema/process.ts`; omitting `process` (`undefined`) falls back to the active process config set at plugin setup (`getActiveProcessConfig()`), and only resolves to schema defaults when no active config is set.

Disabled skills are filtered **AFTER** creation at the array level (`allSkills.filter((skill) => !disabledSkills.has(skill.name))`). Skill objects are not lazy-wrapped differently based on disabled state — they are just filtered out. Config surface: `disabled_skills: z.array(BuiltinSkillNameSchema)` in `src/config/schema/matrixx-config.ts` (names from `BuiltinSkillNameSchema` in `src/config/schema/agent-names.ts`):

```jsonc
// matrixx.jsonc
{
  "disabled_skills": ["playwright", "matrixx-self-config"]
}
```

### 4. `registerSkillTransform` replay

`src/skills/loader/skills.transform.ts` — V2-native skill domain transform, owned by `src/skills/`:

- **Pure replay** of skill entries onto `ctx.skill.transform`. Entry builders in `./skills` are static data plus allocation-only wrappers (no filesystem access, no spawn, no network), so repeated runs over the same entries replay identically.
- Accepts `Record<string, unknown> | BuiltinSkill[] | undefined`; the callback only calls `editor.add(record)`, so re-running over the same entries replays identically.
- Returns `{ registration, registered: string[] }` — the skill names replayed onto the domain.

## SKILL.MD TRIAGE (REMOVED 2026-11-07)

Top-level `src/skills/*/SKILL.md` triage copies were removed — they duplicated a
subset of `builtin/` content and drifted. The `src/skills/dev-browser/references/`
docs were removed as well: nothing loads `.md` at runtime (loader uses `builtin/`
`.ts` only) and the template already inlines the essential setup/scraping
guidance. Do not re-add top-level `SKILL.md` copies or `references/` dirs.

## SKILL.MD POLICY: INSTALLED PACKS ARE THE ONLY CARVE-OUT

Built-in skills are code-only (`builtin/**/*.ts`); they never ship or generate `SKILL.md` assets in this repository. Installed skill packs are the SINGLE documented runtime-`SKILL.md` carve-out: their `SKILL.md` files are written under the pack store (`<config dir>/matrixx/skill-packs/<packId>/<version>/skills/<packId>/`) at install time by the pack installer and are never committed to this repository. Do not re-add top-level `SKILL.md` copies for built-ins (see SKILL.MD TRIAGE above). Pack loading is isolated in `src/skills/packs/` (`loader.ts`, `disable.ts`); user-facing docs live in `docs/guides/skill-packs.md`.

## LAZY LOADING

Since v2.0.0, all **non-browser** skills use lazy template resolution (see LOADER SEMANTICS §2 above).

## BUILT-IN SKILL

`BuiltinSkill` interface (`types.ts`):

```typescript
interface BuiltinSkill {
  name: string;
  description: string;
  template: string;
  license?: string;
  compatibility?: string;
  metadata?: Record<string, unknown>;
  allowedTools?: string[];
  agent?: string;
  model?: string;
  subtask?: boolean;
  argumentHint?: string;
  mcpConfig?: SkillMcpConfig;
}
```

## FACTORY: `createBuiltinSkills(options)`

See LOADER SEMANTICS above. Returns `BuiltinSkill[]` — one eager browser skill plus all non-browser skills as lazy wrappers, minus `disabledSkills`.

## DISABLING SKILLS

```jsonc
// matrixx.jsonc
{
  "disabled_skills": ["playwright", "matrixx-self-config"]
}
```

Names must match `BuiltinSkillNameSchema` (`src/config/schema/agent-names.ts`).

## SKILL LOADING

All skills are loaded from `src/skills/builtin/<category>/` via `createBuiltinSkills()`. No external skill directory loading.

## HOW TO ADD A NEW BUILT-IN SKILL (5 STEPS)

1. **Create the skill file in its category dir:** `src/skills/builtin/<category>/<name>.ts`, exporting a `Skill` object: `export const mySkill: Skill = { name, description, template, ... }`. Pick the existing category that fits (bdd / core / dsl / frontend / market-data / security / zeromq).
2. **Re-export the category index and the root barrel:** add `export { mySkill, MY_SKILL_NAME } from "./my-name"` to `src/skills/builtin/<category>/index.ts`, and add the matching re-export line to the root `src/skills/builtin/index.ts` (type-level access).
3. **Add a lazy factory entry in `src/skills/loader/factories.ts`:** add a `skillFactories` entry using a lazy `require()` factory (`"my-name": () => require("../builtin/<category>/my-name").mySkill`); no static skill imports. DoD-dependent skills use `(processConfig) => require("../builtin/<category>/my-name").createXSkill(processConfig)`. Registration onto the domain goes through `registerSkillTransform` in `./skills.transform.ts`.
4. **Add the skill name to the schema:** add `"my-name"` to `BuiltinSkillNameSchema` in `src/config/schema/agent-names.ts` so `disabled_skills` accepts it (and rebuild the schema if the build embeds it).
5. **Verify:** run typecheck (`bun run typecheck`) and the full suite (`bun run test`). The factory pattern plus the lazy wrapper handles hydration — no other change is needed.

## HOW TO REMOVE A BUILT-IN SKILL

Remove the `skillFactories` entry in `src/skills/loader/factories.ts`. When the skill name is also removed from `BuiltinSkillNameSchema`, add a `null` entry for it in `src/shared/migration/retired-names.ts` (`RETIRED_SKILL_NAMES`) so existing configs migrate softly with a log instead of failing validation. Note: users with `disabled_skills: ["my-skill"]` will see a benign "not found" message.

## KNOWN HOTSPOTS

- `src/skills/builtin/core/git-master/` — multi-file skill (5 files) with many workflow procedures
- `src/skills/builtin/core/rp-research.ts` — references the research skill
- `src/skills/loader/factories.ts` `skillFactories` table — must stay in sync with `builtin/<category>/*.ts` exports
- `src/skills/builtin/core/playwright.ts` — dual export (`playwrightSkill` + `agentBrowserSkill`); only the `browserProvider`-selected one loads

## Skill Description SDO (Skill Discovery Optimization)

All built-in skill descriptions MUST follow the SDO pattern:

**Format:**
```
Use when {trigger1}, {trigger2}, {trigger3} — {1-sentence domain context}. Related: {skill-x}, {skill-y}.
```

**Rules:**
- First sentence MUST contain a trigger pattern (`Use when`, `For ... tasks`, etc.)
- Trigger phrases MUST appear in the first 120 characters (survives `truncateDescription()`)
- Maximum 150 tokens (~500-600 chars)
- Cross-reference max 2 related skills
- No workflow content (phases, agents, step numbers)
- No directives (`MUST USE`, `STRONGLY RECOMMENDED`)

**Example:**
```
GOOD: "Use when setting up auth, configuring login, or implementing access control — authentication and authorization patterns for web APIs. Related: security-api, security-core."
BAD:  "Authentication and authorization. Covers JWT, OAuth, sessions, RBAC, ABAC. Triggers: 'auth', 'login'."
```
