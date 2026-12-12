import { readFileSync } from "node:fs"
import { truncateDescription } from "../../shared/compaction/truncate-description"
import {
  hasWorkingSubstitute,
  isCtxToolsAvailable,
  resolveContextModeDisciplinePath,
  hasGrepGlobToolNames as sharedHasGrepGlobToolNames,
} from "../../shared/policy/context-mode-enforcement"
import { type DcpCompressionMode, resolveDcpCompressionMode } from "../../shared/policy/dcp-guidance"
import { log } from "../../shared/runtime/logger"
import { appendModelDirective } from "./model-directives"
import { triggerFor } from "./skill-triggers"
import type { AgentPromptMetadata } from "./types"

/**
 * Compact builtin rows are the default; `MATRIXX_COMPACT_SKILL_TABLE=0|false`
 * restores the legacy full-description table for comparison and rollback.
 */
export function resolveCompactSkillTable(): boolean {
  const raw = process.env.MATRIXX_COMPACT_SKILL_TABLE
  return raw !== "0" && raw !== "false"
}

const BUILTIN_SKILLS_FOOTER = "Call skill(name) for full detail; triggers are shown to save context."

export interface AvailableAgent {
  name: string
  description: string
  metadata: AgentPromptMetadata
}

export interface AvailableTool {
  name: string
  category: "lsp" | "ast" | "search" | "session" | "command" | "sandbox" | "mcp" | "other"
}

export interface AvailableSkill {
  name: string
  description: string
  location: "user" | "project" | "plugin"
}

export interface AvailableCategory {
  name: string
  description: string
  model?: string
}

export function categorizeTools(toolNames: string[]): AvailableTool[] {
  return toolNames.map((name) => {
    let category: AvailableTool["category"] = "other"
    if (name.startsWith("lsp_")) {
      category = "lsp"
    } else if (name.startsWith("ast_grep") || name === "comment_scan") {
      category = "ast"
    } else if (name.startsWith("ctx_") || name.startsWith("headroom_") || name === "n" || name === "n_file") {
      category = "sandbox"
    } else if (name.startsWith("context7_") || name.startsWith("document_reader_")) {
      category = "mcp"
    } else if (name === "grep" || name === "glob") {
      category = "search"
    } else if (name.startsWith("session_")) {
      category = "session"
    } else if (name === "slashcommand") {
      category = "command"
    }
    return { name, category }
  })
}

function formatToolsForPrompt(tools: AvailableTool[]): string {
  const lspTools = tools.filter((t) => t.category === "lsp")
  const astTools = tools.filter((t) => t.category === "ast")
  const searchTools = tools.filter((t) => t.category === "search")
  const sandboxTools = tools.filter((t) => t.category === "sandbox")
  const mcpTools = tools.filter((t) => t.category === "mcp")

  const parts: string[] = []

  if (sandboxTools.length > 0) {
    parts.push(...sandboxTools.map((t) => `\`${t.name}\``))
  }

  if (mcpTools.length > 0) {
    parts.push(...mcpTools.map((t) => `\`${t.name}\``))
  }

  if (searchTools.length > 0) {
    parts.push(...searchTools.map((t) => `\`${t.name}\``))
  }

  if (lspTools.length > 0) {
    parts.push("`lsp_*`")
  }

  if (astTools.length > 0) {
    parts.push("`ast_grep`")
  }

  return parts.join(", ")
}

export function buildKeyTriggersSection(agents: AvailableAgent[], _skills: AvailableSkill[] = []): string {
  const keyTriggers = agents
    .filter((a) => a.metadata.keyTrigger)
    .map((a) => `- ${a.metadata.keyTrigger}`)

  if (keyTriggers.length === 0) return ""

  return `### Key Triggers (check BEFORE classification):

${keyTriggers.join("\n")}
- **"Look into" + "create PR"** → Not just research. Full implementation cycle expected.`
}

export function buildToolSelectionTable(
  agents: AvailableAgent[],
  tools: AvailableTool[] = [],
  _skills: AvailableSkill[] = []
): string {
  const rows: string[] = [
    "### Tool & Agent Selection:",
    "",
  ]

  rows.push("| Resource | Cost | When to Use |")
  rows.push("|----------|------|-------------|")

  if (tools.length > 0) {
    const toolsDisplay = formatToolsForPrompt(tools)
    rows.push(`| ${toolsDisplay} | FREE | Not Complex, Scope Clear, No Implicit Assumptions |`)
  }

  const costOrder = { FREE: 0, CHEAP: 1, EXPENSIVE: 2 }
  const sortedAgents = [...agents]
    .filter((a) => a.metadata.category !== "utility")
    .sort((a, b) => costOrder[a.metadata.cost] - costOrder[b.metadata.cost])

  for (const agent of sortedAgents) {
    const shortDesc = agent.description.split(".")[0] || agent.description
    rows.push(`| \`${agent.name}\` agent | ${agent.metadata.cost} | ${shortDesc} |`)
  }

  rows.push("")
  rows.push("**Default flow**: trinity/operator + tools → oracle (if required)")

  return rows.join("\n")
}

export function buildExploreSection(agents: AvailableAgent[]): string {
  const exploreAgent = agents.find((a) => a.name === "trinity")
  if (!exploreAgent) return ""

  const useWhen = exploreAgent.metadata.useWhen || []
  const avoidWhen = exploreAgent.metadata.avoidWhen || []

  return `### Trinity = Contextual Grep

Use it as a **peer tool**, not a fallback. Fire liberally.

| Use Direct Tools | Use Trinity Agent |
|------------------|-------------------|
${avoidWhen.map((w) => `| ${w} |  |`).join("\n")}
${useWhen.map((w) => `|  | ${w} |`).join("\n")}`
}

export function buildLibrarianSection(agents: AvailableAgent[]): string {
  const librarianAgent = agents.find((a) => a.name === "operator")
  if (!librarianAgent) return ""

  const useWhen = librarianAgent.metadata.useWhen || []

  return `### Operator = Reference Grep

Search **external references** (docs, OSS, web). Fire proactively when unfamiliar libraries are involved.

| Contextual Grep (Internal) | Reference Grep (External) |
|----------------------------|---------------------------|
| Search OUR codebase | Search EXTERNAL resources |
| Find patterns in THIS repo | Find examples in OTHER repos |
| How does our code work? | How does this library work? |
| Project-specific logic | Official API documentation |
| | Library best practices & quirks |
| | OSS implementation examples |

**Trigger phrases** (fire operator immediately):
${useWhen.map((w) => `- "${w}"`).join("\n")}`
}

export function buildDelegationTable(agents: AvailableAgent[]): string {
  const rows: string[] = [
    "### Delegation Table:",
    "",
    "| Domain | Delegate To | Trigger |",
    "|--------|-------------|---------|",
  ]

  for (const agent of agents) {
    for (const trigger of agent.metadata.triggers) {
      rows.push(`| ${trigger.domain} | \`${agent.name}\` | ${trigger.trigger} |`)
    }
  }

  return rows.join("\n")
}

/**
 * Renders the "User-Installed Skills (HIGH PRIORITY)" block used across multiple agent prompts.
 * Extracted to avoid duplication between buildCategorySkillsDelegationGuide, buildSkillsSection, etc.
 */
export function formatCustomSkillsBlock(
  customRows: string[],
  customSkills: AvailableSkill[],
  headerLevel: "####" | "**" = "####"
): string {
  const customSkillNames = customSkills.map((s) => `"${s.name}"`).join(", ")
  const header = headerLevel === "####"
    ? `#### User-Installed Skills (HIGH PRIORITY)`
    : `**User-Installed Skills (HIGH PRIORITY):**`

  return `${header}

**The user has installed these custom skills. They MUST be evaluated for EVERY delegation.**
Subagents are STATELESS — they lose all custom knowledge unless you pass these skills via \`load_skills\`.

| Skill | Expertise Domain | Source |
|-------|------------------|--------|
${customRows.join("\n")}

> **CRITICAL**: Ignoring user-installed skills when they match the task domain is a failure.
> The user installed ${customSkillNames} for a reason — USE THEM when the task overlaps with their domain.`
}

export function buildCategorySkillsDelegationGuide(
  categories: AvailableCategory[],
  skills: AvailableSkill[],
  compactSkillTable = resolveCompactSkillTable()
): string {
  if (categories.length === 0 && skills.length === 0) return ""

  const categoryRows = categories.map((c) => {
    const desc = c.description || c.name
    return `| \`${c.name}\` | ${desc} |`
  })

  const builtinSkills = skills.filter((s) => s.location === "plugin")
  const customSkills = skills.filter((s) => s.location !== "plugin")

  const builtinRows = builtinSkills.map((s) => {
    const cell = compactSkillTable ? triggerFor(s.name, s.description) : truncateDescription(s.description)
    return `| \`${s.name}\` | ${cell} |`
  })
  const builtinHeader = compactSkillTable ? "| Skill | Trigger |" : "| Skill | Expertise Domain |"
  if (compactSkillTable && builtinSkills.length > 0) builtinRows.push("", BUILTIN_SKILLS_FOOTER)

   const customRows = customSkills.map((s) => {
     const desc = truncateDescription(s.description)
     const source = s.location === "project" ? "project" : "user"
     return `| \`${s.name}\` | ${desc} | ${source} |`
   })

  const customSkillBlock = formatCustomSkillsBlock(customRows, customSkills)

  let skillsSection: string

  if (customSkills.length > 0 && builtinSkills.length > 0) {
    skillsSection = `#### Built-in Skills

${builtinHeader}
|-------|------------------|
${builtinRows.join("\n")}

${customSkillBlock}`
  } else if (customSkills.length > 0) {
    skillsSection = customSkillBlock
  } else {
    skillsSection = `#### Available Skills (Domain Expertise Injection)

Skills inject specialized instructions into the subagent. Read the description to understand when each skill applies.

${builtinHeader}
|-------|------------------|
${builtinRows.join("\n")}`
  }

  return `### Category + Skills Delegation System

**subagent() combines agents and skills for optimal task execution.**

#### Available Categories (Domain-Optimized Models)

Each category is configured with a model optimized for that domain. Read the description to understand when to use it.

| Category | Domain / Best For |
|----------|-------------------|
${categoryRows.join("\n")}

${skillsSection}

---

### MANDATORY: Category + Skill Selection Protocol

**STEP 1: Select Category**
- Read each category's description
- Match task requirements to category domain
- Select the category whose domain BEST fits the task

**STEP 2: Evaluate ALL Skills (Built-in AND User-Installed)**
For EVERY skill listed above, ask yourself:
> "Does this skill's expertise domain overlap with my task?"

- If YES → INCLUDE in \`load_skills=[...]\`
- If NO → You MUST justify why (see below)
${customSkills.length > 0 ? `
> **User-installed skills get PRIORITY.** The user explicitly installed them for their workflow.
> When in doubt about a user-installed skill, INCLUDE it rather than omit it.` : ""}

**STEP 3: Justify Omissions**

If you choose NOT to include a skill that MIGHT be relevant, you MUST provide:

\`\`\`
SKILL EVALUATION for "[skill-name]":
- Skill domain: [what the skill description says]
- Task domain: [what your task is about]
- Decision: OMIT
- Reason: [specific explanation of why domains don't overlap]
\`\`\`

**WHY JUSTIFICATION IS MANDATORY:**
- Forces you to actually READ skill descriptions
- Prevents lazy omission of potentially useful skills
- Subagents are STATELESS - they only know what you tell them
- Missing a relevant skill = suboptimal output

---

### Delegation Pattern

\`\`\`typescript
subagent(
  agent="[selected-agent]",
  description="[3-5 word task title]",
  load_skills=["skill-1", "skill-2"],  // Include ALL relevant skills — ESPECIALLY user-installed ones
  prompt="..."
)
\`\`\`

**ANTI-PATTERN (will produce poor results):**
\`\`\`typescript
subagent(agent="...", description="...", load_skills=[], prompt="...")  // Empty load_skills without justification
\`\`\``
}

export function buildOracleSection(agents: AvailableAgent[]): string {
  const oracleAgent = agents.find((a) => a.name === "oracle")
  if (!oracleAgent) return ""

  const useWhen = oracleAgent.metadata.useWhen || []
  const avoidWhen = oracleAgent.metadata.avoidWhen || []

  return `<Oracle_Usage>
## Oracle — Plan Builder

Oracle is the Plan Builder — creates detailed, structured work plans from user requests. Use oracle when you need comprehensive planning before implementation.

### WHEN to Consult:

| Trigger | Action |
|---------|--------|
${useWhen.map((w) => `| ${w} | Oracle FIRST, then implement |`).join("\n")}

### WHEN NOT to Consult:

${avoidWhen.map((w) => `- ${w}`).join("\n")}

### HARD ROUTING RULE — Plan File Creation (NON-NEGOTIABLE):
- ANY task that creates or edits \`.matrixx/plans/*.md\` MUST use \`subagent(agent='oracle')\` — NEVER \`subagent(agent='...')\` / Mouse
- ANY prompt containing \`Oracle plan\`, \`work plan\`, \`proposal\`, \`TL;DR\`, \`root cause\`, \`pure-host\`, \`fix options\` or similar planning language MUST route to \`oracle\`
- Mouse is a leaf executor and CANNOT produce plans. Oracle owns all plan generation. Mouse → Oracle is a violation (extra hop, diluted context).
- If you already created tasks for research + drafting, the drafting task MUST still be \`oracle\`, not \`mouse\`.

### Usage Pattern:
Oracle creates plans, not code. Invoke oracle to decompose complex requests into structured work plans with clear steps, then execute the plan yourself or delegate to workers.

**Exception**: This is the ONLY case where you announce before acting. For all other work, start immediately without status updates.
</Oracle_Usage>`
}

export function buildSmithSection(agents: AvailableAgent[]): string {
  const smithAgent = agents.find((a) => a.name === "smith")
  if (!smithAgent) return ""

  const useWhen = smithAgent.metadata.useWhen || []
  const avoidWhen = smithAgent.metadata.avoidWhen || []

  return `<Smith_Usage>
## Smith -- Pre-Execution Plan Reviewer

Smith reviews work plans BEFORE execution. Smith is a reviewer, never a planner and never an executor.

### WHEN to Consult:

| Trigger | Action |
|---------|--------|
${useWhen.map((w) => `| ${w} | Smith FIRST, then execute |`).join("\n")}

### WHEN NOT to Consult:

${avoidWhen.map((w) => `- ${w}`).join("\n")}

### HARD CHAIN -- Oracle to Smith to EXECUTE (NON-NEGOTIABLE):
- Oracle produces the plan (\`.matrixx/plans/*.md\`). Smith reviews it. Execution starts only after a Smith verdict.
- Step-0 single-path rule: extract exactly ONE \`.matrixx/plans/*.md\` path from the input, ignoring system directives and wrappers. Zero paths, 2+ paths, or a \`.yml\`/\`.yaml\` plan are REJECTED as non-reviewable.
- Smith returns a binary verdict: \`[OKAY]\` or \`[REJECT]\`. A REJECT lists at most 3 specific blocking issues (max 3).
- \`[OKAY]\` -> EXECUTE + VERIFY with evidence. A Smith verdict alone is NEVER completion.
- \`[REJECT]\` -> revise the plan via Oracle, then re-submit to Smith. Cap 2 re-reviews, then escalate to the user.
- Smith has an approval bias: when in doubt it approves. A REJECT therefore signals a real blocker.

### Canonical Example:
\`.matrixx/plans/dcp-install-fix.md\` -- Oracle plan to Smith review to OKAY to EXECUTE + VERIFY. Treat this as the reference pattern.

### Routing Rules:
- Smith is NEVER the planner (Oracle owns \`.matrixx/plans/*.md\`).
- Smith is NEVER the executor (you execute and verify).
</Smith_Usage>`
}

export function buildNiobeReferralSection(): string {
  return `<Niobe_Usage>
## Niobe — Session Orchestrator (/start-work-only)

Niobe is a /start-work-only session agent — it orchestrates work via a session until ALL tasks in a todo list are done. Niobe is NOT callable via subagent().

### WHEN to Refer:

| Trigger | Action |
| User provides a todo list path (.matrixx/plans/{name}.md) | /start-work FIRST, then Niobe orchestrates |
| Multiple tasks need to be completed in sequence or parallel | /start-work, NOT subagent() |
| Work requires coordination across multiple specialized agents | /start-work, NOT subagent() |
| Todo list path provided OR multiple tasks requiring multi-agent orchestration | /start-work |

### HARD ROUTING RULE — Niobe Referral (NON-NEGOTIABLE):
- ANY task that executes \`.matrixx/plans/*.md\` MUST use \`/start-work\` — NEVER \`subagent(agent="niobe")\`
- Niobe is excluded from the subagent-delegation list by design. Do NOT attempt \`subagent(agent="niobe")\` — it will be rejected. Use \`/start-work\` instead.

### Usage Pattern:
Niobe owns todo-list execution end to end. Invoke /start-work with the plan path so Niobe can decompose and orchestrate the work across specialized agents.
</Niobe_Usage>`
}

export function buildHardBlocksSection(): string {
  const blocks = [
    "| Type error suppression (`as any`, `@ts-ignore`) | Never |",
    "| Commit without explicit request | Never |",
    "| Speculate about unread code | Never |",
    "| Leave code in broken state after failures | Never |",
  ]

  return `## Hard Blocks (NEVER violate)

| Constraint | No Exceptions |
|------------|---------------|
${blocks.join("\n")}`
}

export function buildAntiPatternsSection(): string {
  const patterns = [
    "| **Type Safety** | `as any`, `@ts-ignore`, `@ts-expect-error` |",
    "| **Error Handling** | Empty catch blocks `catch(e) {}` |",
    "| **Testing** | Deleting failing tests to \"pass\" |",
    "| **Search** | Firing agents for single-line typos or obvious syntax errors |",
    "| **Debugging** | Shotgun debugging, random changes |",
  ]

  return `## Anti-Patterns (BLOCKING violations)

| Category | Forbidden |
|----------|-----------|
${patterns.join("\n")}`
}

let cachedRuntimeFull: Record<string, string> = {}
let cachedRuntimeCompact: Record<string, string> = {}
let cachedFallbackFull: Record<string, string> = {}
let cachedFallbackCompact: Record<string, string> = {}

export function _resetDisciplineCacheForTesting(): void {
  cachedRuntimeFull = {}
  cachedRuntimeCompact = {}
  cachedFallbackFull = {}
  cachedFallbackCompact = {}
}

export function hasGrepGlobToolNames(toolNames: readonly string[]): boolean {
  return sharedHasGrepGlobToolNames(toolNames)
}

function compressionRow(dcpMode: DcpCompressionMode): string {
  if (dcpMode === "guided")
    return "| Compression | `compress` never bare without message IDs; proactive on closed sections + ctx_stats; no prose substitute |"
  if (dcpMode === "manual")
    return "| Compression | `compress` only after trigger prompt; no prose substitute (watch ctx_stats) |"
  return "| Compression | No `compress` tool (DCP inactive); no prose substitute (watch ctx_stats) |"
}

function headroomDcpClause(dcpMode: DcpCompressionMode): string {
  if (dcpMode === "guided") return " DCP auto-mode: `compress` never bare without message IDs; proactive on closed sections + ctx_stats; tool absent -> state unavailable and stop, no prose substitute."
  if (dcpMode === "manual") return " DCP manual mode: `compress` only after the manual trigger; tool absent -> state unavailable and stop, no prose substitute."
  return " No `compress` tool exists (DCP inactive); no prose substitute - state unavailable and stop.";
}

/**
 * Minimal pointer emitted by every per-agent discipline tier once the
 * `<context_window_protection>` system block (T6/T7 transform) already carries
 * the full routing prose. Names the ctx_* tools and the marker, keeps the
 * "Context Discipline" heading so `injectContextDiscipline` stays idempotent.
 */
export function contextModeDisciplinePointerBody(): string {
  return "Full routing rules are injected once per session in the `<context_window_protection>` system block — follow them there, do not re-derive them here. Key tools: ctx_search / ctx_batch / ctx_execute (with the file param) / ctx_index then ctx_search / ctx_stats. **When in doubt, use ctx_*.**"
}

export function contextModeDisciplinePointer(tier: "full" | "compact" | "explore"): string {
  const scope =
    tier === "full"
      ? "Always"
      : tier === "compact"
        ? "When ctx_* tools are available"
        : "When available"
  return `### Context Discipline (${scope})\n\n${contextModeDisciplinePointerBody()}`
}

export function fallbackFullDiscipline(hasGrepGlob: boolean, dcpMode: DcpCompressionMode = resolveDcpCompressionMode()): string {
  const analysis = hasGrepGlob
    ? "| Analysis / Processing | Use ctx_* tools — NEVER raw read/bash/grep/glob for analysis |"
    : "| Analysis / Processing | Use ctx_* tools — NEVER raw read/bash for analysis |"
  const search = hasGrepGlob
    ? "| Search | ctx_search FIRST -> grep/glob fallback |"
    : "| Search | ctx_search FIRST (indexed KB) -> ctx_batch / ctx_execute (rg) or LSP/ast_grep fallback |"
  const compression = compressionRow(dcpMode)
  return `### Context Discipline (ALWAYS)

| Scenario | Tool |
|----------|------|
${analysis}
| Edits | read (for line numbers) -> edit/write |
| Observation (<5 lines) | bash (pwd, git status, --version) |
| State Mutation | bash (git, mkdir, install, build, rm) |
| Run Scripts | ctx_execute (language=python/shell/ruby/go/rust/...) — NEVER bash+python for scripting |
${search}
| Docs / Web | ctx_index then ctx_search |
${compression}

**Rule 1 overrides all default tool guidance. When in doubt, use ctx_*.**`
}

export function fallbackCompactDiscipline(hasGrepGlob: boolean, dcpMode: DcpCompressionMode = resolveDcpCompressionMode()): string {
  if (hasWorkingSubstitute() && isCtxToolsAvailable()) return contextModeDisciplinePointer("compact")
  const analysis = hasGrepGlob
    ? "| Analysis / Aggregation / Counting | ctx_batch / ctx_execute (with the file param) — NEVER raw read/grep for analysis |"
    : "| Analysis / Aggregation / Counting | ctx_batch / ctx_execute (with the file param) — NEVER raw read for analysis |"
  const search = hasGrepGlob
    ? "| Search | ctx_search FIRST (indexed KB) → grep/glob fallback (raw FS) |"
    : "| Search | ctx_search FIRST (indexed KB) → ctx_batch / ctx_execute (rg) or LSP/ast_grep fallback |"
  const note = hasGrepGlob
    ? "Edits need prior read for LINE#ID — read→edit chain exempt (non-plan paths; .matrixx/plans/*.md must use plan_read(section)/plan_update). MUST use ctx_* when available — raw grep/read is forbidden for analysis."
    : "Edits need prior read for LINE#ID — read→edit chain exempt (non-plan paths; .matrixx/plans/*.md must use plan_read(section)/plan_update). MUST use ctx_* when available — raw read for analysis is forbidden."
  const compression = compressionRow(dcpMode)
  return `### Context Discipline (when ctx_* available)

| Scenario | Tool |
|----------|------|
${analysis}
${search}
| Run Scripts | ctx_execute (language=python/shell/ruby/go/rust/...) — never bash+python for scripting |
| Docs / Web | ctx_index then ctx_search |
${compression}

${note}`
}

function exploreCtxPart(hasGrepGlob: boolean): string {
  return hasGrepGlob
    ? "MUST use ctx_search for indexed hits → grep/glob fallback ONLY when ctx_* unavailable; use ctx_batch / ctx_execute for multi-file analysis; use ctx_index then ctx_search for docs/web. Raw grep/read/glob for analysis is forbidden when ctx_* is available."
    : "MUST use ctx_search for indexed hits → ctx_batch / ctx_execute (rg) or LSP/ast_grep fallback ONLY when ctx_* unavailable; use ctx_batch / ctx_execute for multi-file analysis; use ctx_index then ctx_search for docs/web. Raw read for analysis is forbidden when ctx_* is available."
}


function stripDisciplineHeader(content: string): string {
  return content.trim()
}

function readDisciplineFile(): { text: string; version: string; path: string } {
  const p = resolveContextModeDisciplinePath()
  if (!p) throw new Error("discipline file not found")
  const raw = readFileSync(p, "utf8")
  let version = "1.0.169"
  try {
    const pkgResolved = require.resolve("context-mode/package.json")
    const pkgRaw = readFileSync(pkgResolved, "utf8")
    const pkg = JSON.parse(pkgRaw)
    if (pkg.version) version = pkg.version
  } catch {}
  const body = stripDisciplineHeader(raw)
  const text = body.includes("<!-- discipline") ? body : `${body}\n\n<!-- discipline v${version} Elastic-2.0 -->`
  return { text, version, path: p }
}

function loadDiscipline(kind: "full" | "compact", hasGrepGlob = true, dcpMode: DcpCompressionMode = resolveDcpCompressionMode(), modelID?: string): string {
  if (hasWorkingSubstitute() && isCtxToolsAvailable()) return appendModelDirective(contextModeDisciplinePointer(kind), modelID)
  const fallbackKey = `${hasGrepGlob ? "1" : "0"}:${dcpMode}`
  const runtimeCache = kind === "full" ? cachedRuntimeFull : cachedRuntimeCompact
  const fallbackCache = kind === "full" ? cachedFallbackFull : cachedFallbackCompact
  const label = kind === "full" ? "context-discipline" : "compact-discipline"
  if (runtimeCache[fallbackKey]) return appendModelDirective(runtimeCache[fallbackKey], modelID)
  if (fallbackCache[fallbackKey]) return appendModelDirective(fallbackCache[fallbackKey], modelID)
  try {
    const { text, version, path } = readDisciplineFile()
    runtimeCache[fallbackKey] = text
    log(`${label} loaded`, { path, version })
    return appendModelDirective(text, modelID)
  } catch (e) {
    log(`${label} fallback`, { error: String(e) })
    const fallback = kind === "full" ? fallbackFullDiscipline(hasGrepGlob, dcpMode) : fallbackCompactDiscipline(hasGrepGlob, dcpMode)
    fallbackCache[fallbackKey] = fallback
    return appendModelDirective(fallback, modelID)
  }
}
function loadContextModeDiscipline(hasGrepGlob = true, dcpMode: DcpCompressionMode = resolveDcpCompressionMode(), modelID?: string): string {
  return loadDiscipline("full", hasGrepGlob, dcpMode, modelID)
}


export function buildContextDisciplineSection(hasContextMode = false, hasGrepGlob = true, dcpMode: DcpCompressionMode = resolveDcpCompressionMode(), modelID?: string): string {
  if (!hasContextMode) return ""
  return loadContextModeDiscipline(hasGrepGlob, dcpMode, modelID)
}

export function buildHeadroomSection(hasHeadroom = false, dcpMode: DcpCompressionMode = resolveDcpCompressionMode(), modelID?: string): string {
  if (!hasHeadroom) return "";
  const dcpClause = headroomDcpClause(dcpMode);
  return appendModelDirective(`### Headroom Proxy Discipline (ALWAYS when headroom_* tools present)

| Scenario | Tool / Action |
|----------|----------------|
| Retrieval from compressed history | Use headroom_retrieve / headroom_search — NEVER re-read full history |
| Stats / diagnostics | headroom_stats or headroom dashboard |
| Proxy not running | headroom doctor / check http://127.0.0.1:8787 (HEADROOM_PROXY_URL) |

**Headroom L4 is transport-level (CacheAligner->ContentRouter->CCR). It complements L1 RTK, L2 context-mode, L3 DCP — do not duplicate their discipline. Compression ownership: the \`compress\` tool is DCP's — never call it bare without message IDs or invoke /dcp-compress; proactive on closed sections with IDs + headroom/ctx_stats signals.${dcpClause}**`, modelID);
}


function loadCompactContextDiscipline(hasGrepGlob = true, dcpMode: DcpCompressionMode = resolveDcpCompressionMode(), modelID?: string): string {
  return loadDiscipline("compact", hasGrepGlob, dcpMode, modelID)
}


export function buildCompactContextDisciplineSection(hasContextMode = false, hasGrepGlob = true, dcpMode: DcpCompressionMode = resolveDcpCompressionMode(), modelID?: string): string {
  if (!hasContextMode) return "";
  return loadCompactContextDiscipline(hasGrepGlob, dcpMode, modelID);
}

export function buildExploreDisciplineSection(hasContextMode = false, hasHeadroom = false, hasGrepGlob = true, modelID?: string): string {
  if (!hasContextMode && !hasHeadroom) return "";
  const parts: string[] = [];
  if (hasContextMode) {
    parts.push(hasWorkingSubstitute() && isCtxToolsAvailable() ? contextModeDisciplinePointerBody() : exploreCtxPart(hasGrepGlob));
  }
  if (hasHeadroom) {
    parts.push("Use headroom_retrieve / headroom_search for compressed history — NEVER re-read full history.");
  }
  return appendModelDirective(`### Context Discipline (when available)\n\n${parts.join(" ")}`, modelID);
}

export function buildRedpillSection(
  agents: AvailableAgent[],
  categories: AvailableCategory[],
  skills: AvailableSkill[]
): string {
  const lines: string[] = []

  if (categories.length > 0) {
    lines.push("**Categories** (for implementation tasks):")
    for (const cat of categories) {
      const shortDesc = cat.description || cat.name
      lines.push(`- \`${cat.name}\`: ${shortDesc}`)
    }
    lines.push("")
  }

  if (skills.length > 0) {
    const builtinSkills = skills.filter((s) => s.location === "plugin")
    const customSkills = skills.filter((s) => s.location !== "plugin")

    if (builtinSkills.length > 0) {
      lines.push("**Built-in Skills** (combine with categories):")
      for (const skill of builtinSkills) {
        const shortDesc = skill.description.split(".")[0] || skill.description
        lines.push(`- \`${skill.name}\`: ${shortDesc}`)
      }
      lines.push("")
    }

    if (customSkills.length > 0) {
      lines.push("**User-Installed Skills** (HIGH PRIORITY - user installed these for their workflow):")
      for (const skill of customSkills) {
        const shortDesc = skill.description.split(".")[0] || skill.description
        lines.push(`- \`${skill.name}\`: ${shortDesc}`)
      }
      lines.push("")
    }
  }

  if (agents.length > 0) {
    const redpillAgentPriority = ["trinity", "operator", "plan", "oracle", "merovingian"]
    const sortedAgents = [...agents].sort((a, b) => {
      const aIdx = redpillAgentPriority.indexOf(a.name)
      const bIdx = redpillAgentPriority.indexOf(b.name)
      if (aIdx === -1 && bIdx === -1) return 0
      if (aIdx === -1) return 1
      if (bIdx === -1) return -1
      return aIdx - bIdx
    })

    lines.push("**Agents** (for specialized consultation/exploration):")
    for (const agent of sortedAgents) {
      const shortDesc = agent.description.length > 120 ? `${agent.description.slice(0, 120)}...` : agent.description
      const suffix = agent.name === "trinity" || agent.name === "operator" ? " (multiple)" : ""
      lines.push(`- \`${agent.name}${suffix}\`: ${shortDesc}`)
    }
  }

  return lines.join("\n")
}
