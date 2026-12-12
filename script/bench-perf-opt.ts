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
 * (the pre-change full read); `--mode after` passes the 64 KiB default. Items 1/4
 * are measurement-exempt until their own PRs add a bench.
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
    "  --item 3  matrix-loop transcript tail reads",
    "  --item 4  rules-injector content cache (pending: PR 2)",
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

// ---------------------------------------------------------------- main
async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2))
  if (parsed === null) {
    process.stderr.write(usage() + "\n")
    process.exit(2)
  }
  const { item, mode } = parsed
  if (item !== 2 && item !== 3) {
    process.stdout.write(
      [`item=${item}`, `mode=${mode}`, "measurement-exempt: bench lands with the item's PR"].join("\n") + "\n",
    )
    process.exit(0)
  }
  const lines = item === 2 ? await benchItem2(mode) : await benchItem3(mode)
  const file = writeEvidence(item, mode, lines)
  process.stdout.write(lines.join("\n") + "\n")
  process.stderr.write(`wrote ${file}\n`)
}

await main()
