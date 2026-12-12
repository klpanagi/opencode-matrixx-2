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
 * the two modes. Items 1/3 are measurement-exempt until their own PRs add a
 * bench; item 4 measures the rule-file cache module in isolation (injector
 * dedupe excluded) and labels that level explicitly in its output.
 */
/// <reference types="bun-types" />
import { execSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { MatrixxConfig } from "../src/config"
import { IN_PROCESS_PINNED_VERSION, RTK_PASSTHROUGH_COMMANDS } from "../src/hooks/rtk-bash-rewriter/constants"
import {
  createRtkBashRewriterHook,
  type RtkProbeResult,
  type RtkRewriteProcess,
} from "../src/hooks/rtk-bash-rewriter/hook"
import { REWRITE_TABLE, REWRITE_TABLE_SIZE } from "../src/hooks/rtk-bash-rewriter/in-process-rewrite"
import { createRuleFileCache } from "../src/hooks/post-read-injector/rule-file-cache"
import type { MatrixxContext } from "../src/plugin/tool/context"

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
    "  --item 1  compact builtin skills table (pending: PR 4)",
    "  --item 2  in-process rtk rewrite spawn counts",
    "  --item 3  matrix-loop transcript tail reads (pending: PR 3)",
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
  if (item === 1 || item === 3) {
    process.stdout.write(
      [`item=${item}`, `mode=${mode}`, "measurement-exempt: bench lands with the item's PR"].join("\n") + "\n",
    )
    process.exit(0)
  }
  const lines = item === 2 ? await benchItem2(mode) : await benchItem4(mode)
  const file = writeEvidence(item, mode, lines)
  process.stdout.write(lines.join("\n") + "\n")
  process.stderr.write(`wrote ${file}\n`)
}

await main()
