/**
 * Before/after benchmark harness for the perf-opt Items 1..4.
 *
 * CLI:
 *   bun script/bench-perf-opt.ts --item <1..4> --mode <before|after>
 *
 * - 5 runs per invocation, reports the median of each COUNTER (gate metrics are
 *   counts; wall-clock is illustrative and not emitted).
 * - Line-oriented `key=value` output, one metric per line.
 * - Writes evidence to .matrixx/evidence/perf-opt/item-<N>-<mode>.txt with a
 *   provenance header (git HEAD, ISO timestamp, run count).
 * - Invalid --item / --mode prints usage to stderr and exits non-zero WITHOUT
 *   creating or clobbering any evidence file.
 *
 * Item 2 drives 100 eligible + 100 passthrough commands through the real hook
 * with a fake `rtk rewrite` spawn (SIMULATED_RTK_SPAWN_MS per call; no binary,
 * no network). `--mode before` probes a mismatched version so the in-process
 * table always falls through to spawn; `--mode after` probes the pinned version
 * so table hits rewrite in-process. `eligible_spawns` is the gate that separates
 * the two modes.
 *
 * Item 3 scans five generated transcripts (1 KB, 64 KB, 200 KB, 1 MB, and a
 * 1 MB transcript without a promise), the first four with a promise on the last
 * line, through the real completion detector. `--mode before` passes tailBytes 0
 * (the pre-change full read); `--mode after` passes the 64 KiB default. Item 1
 * renders the real Morpheus, Keymaker and Niobe prompts and gates the skills
 * SECTION only (full prompts are informational). Item 4 measures the rule-file
 * cache module in isolation (injector dedupe excluded) and labels that level
 * explicitly in its output. All four items are implemented.
 */
/// <reference types="bun-types" />
import { execSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MatrixxConfig } from "../src/config"
import {
  DEFAULT_COMPLETION_TAIL_BYTES,
  scanTranscript,
  type TranscriptScanResult,
} from "../src/hooks/matrix-loop/completion-promise-detector"
import { IN_PROCESS_PINNED_VERSION, RTK_PASSTHROUGH_COMMANDS } from "../src/hooks/rtk-bash-rewriter/constants"
import {
  createRtkBashRewriterHook,
  type RtkProbeResult,
  type RtkRewriteProcess,
} from "../src/hooks/rtk-bash-rewriter/hook"
import { REWRITE_TABLE, REWRITE_TABLE_SIZE } from "../src/hooks/rtk-bash-rewriter/in-process-rewrite"
import { createRuleFileCache } from "../src/hooks/post-read-injector/rule-file-cache"
import type { MatrixxContext } from "../src/plugin/tool/context"
import { createKeymakerAgent } from "../src/agents/definitions/keymaker"
import { createMorpheusAgent } from "../src/agents/definitions/morpheus"
import { createNiobeAgent } from "../src/agents/definitions/niobe"
import { buildAvailableSkills } from "../src/agents/registry/available-skills"
import type { AvailableCategory, AvailableSkill } from "../src/agents/shared/dynamic-agent-prompt-builder"
import { CATEGORY_DESCRIPTIONS } from "../src/shared/subagent/delegation-constants"
import { mergeCategories } from "../src/shared/tool/merge-categories"
import { createBuiltinSkills } from "../src/skills"

type Mode = "before" | "after"

interface Args {
  readonly item: number
  readonly mode: Mode
}

const RUNS = 5
const EVIDENCE_DIR = join(process.cwd(), ".matrixx", "evidence", "perf-opt")

// ---------------------------------------------------------------- CLI parsing
function parseArgs(argv: string[]): Args | null {
  let itemRaw: string | undefined
  let modeRaw: string | undefined
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--item") itemRaw = argv[i + 1]
    if (argv[i] === "--mode") modeRaw = argv[i + 1]
  }
  if (itemRaw === undefined || modeRaw === undefined) return null
  const item = Number(itemRaw)
  if (!Number.isInteger(item) || item < 1 || item > 4) return null
  if (modeRaw !== "before" && modeRaw !== "after") return null
  return { item, mode: modeRaw }
}

function usage(): string {
  return [
    "usage: bun script/bench-perf-opt.ts --item <1..4> --mode <before|after>",
    "",
    "  --item 1  compact builtin skills table (rendered section chars)",
    "  --item 2  in-process rtk rewrite spawn counts",
    "  --item 3  matrix-loop transcript tail reads",
    "  --item 4  rule-file content cache read counts",
  ].join("\n")
}

// ---------------------------------------------------------------- stats helpers
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] as number
}

function gitHead(): string {
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf-8" }).trim()
  } catch {
    return "unknown"
  }
}

// ---------------------------------------------------------------- evidence writer
function writeEvidence(item: number, mode: Mode, lines: string[]): string {
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  const header = [
    `# item=${item} mode=${mode}`,
    `# git_head=${gitHead()}`,
    `# timestamp=${new Date().toISOString()}`,
    `# runs=${RUNS}`,
  ]
  const filePath = join(EVIDENCE_DIR, `item-${item}-${mode}.txt`)
  Bun.write(filePath, [...header, ...lines].join("\n") + "\n")
  return filePath
}

// ---------------------------------------------------------------- Item 1
// The skills SECTION is the gate, not the whole prompt: agent prompts carry
// role, category and protocol prose this item does not touch. Every entrypoint
// that renders the delegation guide is measured on its real `.system`, and
// full-prompt sizes stay informational.
const ITEM1_SECTION_START = "#### Available Skills (Domain Expertise Injection)"
const ITEM1_SECTION_END = "\n\n---"
const ITEM1_SECTION_GATE = 5_000
const ITEM1_ENV_KEY = "MATRIXX_COMPACT_SKILL_TABLE"
const ITEM1_ENTRYPOINTS = ["morpheus", "keymaker", "niobe"] as const

type Item1Builder = (skills: AvailableSkill[], categories: AvailableCategory[]) => string

function item1Entrypoints(): Array<{ name: string; build: Item1Builder }> {
  const model = "anthropic/claude-sonnet-4"
  return [
    {
      name: "morpheus",
      build: (skills, categories) => createMorpheusAgent(model, [], [], skills, categories).system ?? "",
    },
    {
      name: "keymaker",
      build: (skills, categories) => createKeymakerAgent(model, [], [], skills, categories).system ?? "",
    },
    {
      name: "niobe",
      build: (skills) => createNiobeAgent({ model, availableSkills: skills }).system ?? "",
    },
  ]
}

function extractSkillsSection(prompt: string): string {
  const start = prompt.indexOf(ITEM1_SECTION_START)
  if (start < 0) throw new Error(`skills section not found: ${ITEM1_SECTION_START}`)
  const end = prompt.indexOf(ITEM1_SECTION_END, start)
  return end < 0 ? prompt.slice(start) : prompt.slice(start, end)
}

function item1Sample(mode: Mode): Record<string, number> {
  const previous = process.env[ITEM1_ENV_KEY]
  if (mode === "before") process.env[ITEM1_ENV_KEY] = "0"
  else delete process.env[ITEM1_ENV_KEY]
  try {
    const opts = { browserProvider: undefined, disabledSkills: undefined }
    const builtin = createBuiltinSkills(opts)
    const skills = buildAvailableSkills(builtin, opts.browserProvider, opts.disabledSkills)
    const categories: AvailableCategory[] = Object.entries(mergeCategories(undefined)).map(([name]) => ({
      name,
      description: CATEGORY_DESCRIPTIONS[name] ?? "General tasks",
    }))
    let namesRendered = builtin.length
    const sample: Record<string, number> = { builtin_skills: builtin.length }
    for (const entrypoint of item1Entrypoints()) {
      const prompt = entrypoint.build(skills, categories)
      const section = extractSkillsSection(prompt)
      const rendered = builtin.filter((skill) => section.includes(`\`${skill.name}\``)).length
      namesRendered = Math.min(namesRendered, rendered)
      sample[`${entrypoint.name}_section_chars`] = section.length
      sample[`${entrypoint.name}_prompt_chars`] = prompt.length
    }
    sample.skill_names_rendered = namesRendered
    return sample
  } finally {
    if (previous === undefined) delete process.env[ITEM1_ENV_KEY]
    else process.env[ITEM1_ENV_KEY] = previous
  }
}

async function benchItem1(mode: Mode): Promise<string[]> {
  const samples: Array<Record<string, number>> = []
  for (let run = 0; run < RUNS; run++) samples.push(item1Sample(mode))
  const pick = (key: string): number => median(samples.map((sample) => sample[key] ?? 0))
  const lines = ["item=1", `mode=${mode}`]
  for (const name of ITEM1_ENTRYPOINTS) lines.push(`${name}_section_chars=${pick(`${name}_section_chars`)}`)
  for (const name of ITEM1_ENTRYPOINTS) {
    lines.push(`${name}_prompt_chars_informational=${pick(`${name}_prompt_chars`)}`)
  }
  lines.push(`skill_names_rendered=${pick("skill_names_rendered")}`)
  lines.push(`builtin_skills=${pick("builtin_skills")}`)
  lines.push(`section_gate_chars=${ITEM1_SECTION_GATE}`)
  return lines
}

// ---------------------------------------------------------------- Item 2
// Eligible corpus cycles the pinned rewrite table: every head is outside
// RTK_PASSTHROUGH_COMMANDS, and after mode can only reach zero spawns when
// every eligible command is a table hit.
const ELIGIBLE_POOL = [...REWRITE_TABLE.keys()]
const ELIGIBLE_COMMANDS = Array.from(
  { length: 100 },
  (_, i) => ELIGIBLE_POOL[i % ELIGIBLE_POOL.length] as string,
)

// Passthrough corpus cycles rtk's ignore register with a harmless argument so
// each row stays a simple command.
const PASSTHROUGH_POOL = [...RTK_PASSTHROUGH_COMMANDS]
const PASSTHROUGH_COMMANDS = Array.from(
  { length: 100 },
  (_, i) => `${PASSTHROUGH_POOL[i % PASSTHROUGH_POOL.length] as string} arg${i}`,
)

const SIMULATED_RTK_SPAWN_MS = 10

const ITEM2_COUNTERS = ["eligible_spawns", "passthrough_spawns", "rewrites_changed"] as const

function streamFromString(value: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(value))
      controller.close()
    },
  })
}

/** Mismatched version forces the spawn path; the pinned version enables the table. */
function probeFor(mode: Mode): RtkProbeResult {
  return {
    capability: "rewrite",
    version: mode === "after" ? IN_PROCESS_PINNED_VERSION : "0.0.0-before",
  }
}

async function item2Sample(mode: Mode): Promise<Record<string, number>> {
  let spawns = 0
  let simulatedSpawnMs = 0
  const spawn = (cmd: string[]): RtkRewriteProcess => {
    const command = cmd[2] ?? ""
    spawns++
    simulatedSpawnMs += SIMULATED_RTK_SPAWN_MS
    return { exited: Promise.resolve(3), stdout: streamFromString(`rtk ${command}`) }
  }
  const hook = createRtkBashRewriterHook({} as MatrixxContext, { rtk: { enabled: true } } as MatrixxConfig, {
    which: () => "/usr/bin/rtk",
    probe: () => probeFor(mode),
    spawn,
  })
  const invoke = async (command: string): Promise<number> => {
    const output: { args: Record<string, unknown> } = { args: { command } }
    await hook["tool.execute.before"]({ tool: "bash", sessionID: "bench", callID: "1" }, output)
    return output.args.command === command ? 0 : 1
  }
  let rewritesChanged = 0
  for (const command of ELIGIBLE_COMMANDS) rewritesChanged += await invoke(command)
  const eligibleSpawns = spawns
  for (const command of PASSTHROUGH_COMMANDS) await invoke(command)
  return {
    eligible_spawns: eligibleSpawns,
    passthrough_spawns: spawns - eligibleSpawns,
    rewrites_changed: rewritesChanged,
    table_size: REWRITE_TABLE_SIZE,
    simulated_spawn_ms: simulatedSpawnMs,
  }
}

async function benchItem2(mode: Mode): Promise<string[]> {
  const samples: Array<Record<string, number>> = []
  for (let run = 0; run < RUNS; run++) samples.push(await item2Sample(mode))
  const lines = ["item=2", `mode=${mode}`]
  for (const key of ITEM2_COUNTERS) {
    lines.push(`${key}=${median(samples.map((sample) => sample[key] ?? 0))}`)
  }
  lines.push(`table_size=${median(samples.map((sample) => sample.table_size ?? 0))}`)
  lines.push(`simulated_spawn_ms=${median(samples.map((sample) => sample.simulated_spawn_ms ?? 0))}`)
  lines.push(`eligible_commands=${ELIGIBLE_COMMANDS.length}`)
  lines.push(`passthrough_commands=${PASSTHROUGH_COMMANDS.length}`)
  return lines
}

// ---------------------------------------------------------------- Item 3
const ITEM3_TRANSCRIPTS: ReadonlyArray<{ key: string; bytes: number; promise: boolean }> = [
  { key: "t1kb", bytes: 1024, promise: true },
  { key: "t64kb", bytes: 64 * 1024, promise: true },
  { key: "t200kb", bytes: 200 * 1024, promise: true },
  { key: "t1mb", bytes: 1024 * 1024, promise: true },
  { key: "t1mb_nopromise", bytes: 1024 * 1024, promise: false },
]

function buildTranscript(targetBytes: number, promise: boolean): string {
  const padding = JSON.stringify({ type: "assistant", content: [{ type: "text", text: "still working on it" }] })
  const last = JSON.stringify({
    type: "assistant",
    content: [{ type: "text", text: promise ? "finished <promise>DONE</promise>" : "no completion here" }],
  })
  const lines: string[] = []
  let size = last.length + 1
  while (size + padding.length + 1 <= targetBytes) {
    lines.push(padding)
    size += padding.length + 1
  }
  lines.push(last)
  return lines.join("\n") + "\n"
}

async function benchItem3(mode: Mode): Promise<string[]> {
  const tailBytes = mode === "before" ? 0 : DEFAULT_COMPLETION_TAIL_BYTES
  const dir = mkdtempSync(join(tmpdir(), "bench-perf-opt-item3-"))
  try {
    const transcripts = ITEM3_TRANSCRIPTS.map(({ key, bytes, promise }) => {
      const path = join(dir, `${key}.jsonl`)
      writeFileSync(path, buildTranscript(bytes, promise), "utf-8")
      return { key, path }
    })
    const samples = new Map<string, TranscriptScanResult[]>()
    for (let run = 0; run < RUNS; run++) {
      for (const { key, path } of transcripts) {
        const result = scanTranscript(path, "DONE", tailBytes)
        samples.set(key, [...(samples.get(key) ?? []), result])
      }
    }
    const lines = ["item=3", `mode=${mode}`, `tail_bytes=${tailBytes}`]
    for (const { key } of transcripts) {
      const results = samples.get(key) ?? []
      lines.push(`${key}_bytes_read=${median(results.map((result) => result.bytesRead))}`)
      lines.push(`${key}_mode=${results[0]?.mode ?? "none"}`)
      lines.push(`${key}_json_parses=${median(results.map((result) => result.jsonParses))}`)
      lines.push(`${key}_completed=${results.every((result) => result.completed) ? 1 : 0}`)
      // scanTranscript is filesystem-only, so api_calls is structurally 0 in both modes.
      lines.push(`${key}_api_calls=0`)
    }
    const oneMb = transcripts.find((entry) => entry.key === "t1mb")
    const oneMbBytes = oneMb ? statSync(oneMb.path).size : 0
    const windowIterations = Math.ceil(oneMbBytes / DEFAULT_COMPLETION_TAIL_BYTES)
    lines.push(
      `tradeoff=1 MB completes from the tail until iteration ${windowIterations}; every later non-completion idle reads window + full (plan R4 fallback, not a regression)`,
    )
    return lines
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// ---------------------------------------------------------------- Item 4
// Cache-module microbenchmark, NOT an injector-level measurement: a synthetic
// workspace of 20 rule files is driven through 5 `cache.get()` passes with the
// injector's seenRulePaths / realPaths / contentHash dedupe deliberately
// excluded. `before` disables the cache, which restores one content read per
// candidate per pass; `after` reuses the parsed entry, so content reads
// collapse to one per file per session. Stat probes and successful gets stay
// identical because every pass still validates freshness. Gate line names are
// fixed by the plan; the `model=` line records the level being measured.
const ITEM4_RULE_COUNT = 20
const ITEM4_PASSES = 5
const ITEM4_COUNTERS = ["content_reads", "bytes_read", "stat_calls", "rules_injected"] as const

function createRuleWorkspace(): { root: string; rulePaths: string[] } {
  const root = mkdtempSync(join(tmpdir(), "bench-perf-opt-item4-"))
  const rulesDir = join(root, ".cursor", "rules")
  mkdirSync(rulesDir, { recursive: true })
  const rulePaths: string[] = []
  for (let i = 0; i < ITEM4_RULE_COUNT; i++) {
    const name = `rule-${String(i).padStart(2, "0")}.mdc`
    const rulePath = join(rulesDir, name)
    writeFileSync(
      rulePath,
      `---\nalwaysApply: true\ndescription: rule ${i}\n---\nrule body ${i} ${"x".repeat(40)}\n`,
    )
    rulePaths.push(rulePath)
  }
  return { root, rulePaths }
}

function item4Sample(mode: Mode): Record<string, number> {
  const { root, rulePaths } = createRuleWorkspace()
  const cache = createRuleFileCache({ config: { rule_content_cache: mode === "after" } })
  let rulesInjected = 0
  for (let pass = 0; pass < ITEM4_PASSES; pass++) {
    for (const rulePath of rulePaths) {
      if (cache.get(rulePath) !== null) rulesInjected += 1
    }
  }
  const stats = cache.stats()
  rmSync(root, { recursive: true, force: true })
  return {
    content_reads: stats.reads,
    bytes_read: stats.bytesRead,
    stat_calls: stats.stats,
    rules_injected: rulesInjected,
  }
}

async function benchItem4(mode: Mode): Promise<string[]> {
  const envKey = "MATRIXX_RULE_CONTENT_CACHE"
  const previous = process.env[envKey]
  delete process.env[envKey]
  try {
    const samples: Array<Record<string, number>> = []
    for (let run = 0; run < RUNS; run++) samples.push(item4Sample(mode))
    const lines = ["item=4", `mode=${mode}`]
    for (const key of ITEM4_COUNTERS) {
      lines.push(`${key}=${median(samples.map((sample) => sample[key] ?? 0))}`)
    }
    lines.push(`rule_files=${ITEM4_RULE_COUNT}`)
    lines.push(`passes=${ITEM4_PASSES}`)
    lines.push("model=cache-level (injector dedupe excluded)")
    return lines
  } finally {
    if (previous !== undefined) process.env[envKey] = previous
  }
}

// ---------------------------------------------------------------- main
async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2))
  if (parsed === null) {
    process.stderr.write(usage() + "\n")
    process.exit(2)
  }
  const { item, mode } = parsed
  const lines =
    item === 1
      ? await benchItem1(mode)
      : item === 2
        ? await benchItem2(mode)
        : item === 3
          ? await benchItem3(mode)
          : await benchItem4(mode)
  const file = writeEvidence(item, mode, lines)
  process.stdout.write(lines.join("\n") + "\n")
  process.stderr.write(`wrote ${file}\n`)
}

await main()
