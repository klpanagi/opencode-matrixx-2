import type { MatrixxConfig } from "../../config"
import type { MatrixxContext } from "../../plugin/tool/context"
import { log } from "../../shared"
import { isShellTool } from "../../shared/io/shell-tool-name"
import { isPassthroughOnly, RTK_BINARY_NAME, RTK_REWRITE_COMMAND } from "./constants"
import { rewriteInProcess } from "./in-process-rewrite"

/**
 * Cached capability of the `rtk` binary, resolved once per hook instance.
 *
 * - `rewrite`: the binary advertises a `rewrite` subcommand (the registry exists).
 * - `passthrough`: the binary works but exposes no rewrite command, so no
 *   command can be rewritten. Matches the exit-code policy — a spawn could only
 *   reproduce the non-0/3 passthrough below.
 * - `unknown`: the probe was inconclusive; keep the pre-T6 always-spawn path.
 */
export type RtkRewriteCapability = "rewrite" | "passthrough" | "unknown"
/** Cached one-time probe result: what the binary can do and which version it is. */
export type RtkProbeResult = { capability: RtkRewriteCapability; version: string | null }

/** One `rtk rewrite` subprocess, structurally compatible with a piped `Bun.spawn`. */
export interface RtkRewriteProcess {
  readonly exited: Promise<number>
  readonly stdout: ReadableStream<Uint8Array>
}

/** Injection seams (tests/bench only; production call sites use the defaults). */
export interface RtkBashRewriterDeps {
  /** Binary lookup; defaults to `Bun.which`. */
  readonly which?: (binary: string) => string | null
  /** Rewrite subprocess factory; defaults to `Bun.spawn`. */
  readonly spawn?: (cmd: string[]) => RtkRewriteProcess
  /** One-time capability and version probe; defaults to `rtk --help` and `rtk --version`. */
  readonly probe?: (binary: string) => RtkProbeResult
  /** Rewrite decision; defaults to `rewriteInProcess`. A null result falls back to spawn. */
  readonly rewrite?: (command: string, version: string | null) => string | null
}

/** A lowercase `rewrite` entry with a description in `rtk --help`'s command list. */
const REWRITE_COMMAND_PATTERN = /\n\s+rewrite\s+\S/

/** Marks rtk's clap-shaped help page, so absence of `rewrite` is a real signal. */
const HELP_COMMANDS_HEADER = /^Commands:\s*$/m

/** First capture of `rtk --version` output (`rtk 0.43.0` -> `0.43.0`). */
const VERSION_PATTERN = /rtk (\S+)/

function defaultWhich(binary: string): string | null {
  return Bun.which(binary)
}

function defaultSpawn(cmd: string[]): RtkRewriteProcess {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" })
  return { exited: proc.exited, stdout: proc.stdout }
}

function probeCapability(binary: string): RtkRewriteCapability {
  try {
    // Bound the one-time probe so a wedged binary cannot stall plugin init.
    const result = Bun.spawnSync([binary, "--help"], { stdout: "pipe", stderr: "pipe", timeout: 1000 })
    if (result.exitCode !== 0) return "unknown"
    const help = result.stdout.toString()
    // Only trust a help page shaped like rtk's clap output before concluding absence.
    if (!HELP_COMMANDS_HEADER.test(help)) return "unknown"
    return REWRITE_COMMAND_PATTERN.test(help) ? "rewrite" : "passthrough"
  } catch {
    return "unknown"
  }
}

function probeVersion(binary: string): string | null {
  try {
    const result = Bun.spawnSync([binary, "--version"], { stdout: "pipe", stderr: "pipe", timeout: 1000 })
    if (result.exitCode !== 0) return null
    return VERSION_PATTERN.exec(result.stdout.toString())?.[1] ?? null
  } catch {
    return null
  }
}

function defaultProbe(binary: string): RtkProbeResult {
  return { capability: probeCapability(binary), version: probeVersion(binary) }
}

export function createRtkBashRewriterHook(
  _ctx: MatrixxContext,
  config: MatrixxConfig,
  deps: RtkBashRewriterDeps = {},
) {
  const rtkConfig = config.rtk
  const binaryPath = rtkConfig?.binary_path ?? RTK_BINARY_NAME
  const which = deps.which ?? defaultWhich
  const spawn = deps.spawn ?? defaultSpawn
  const probe = deps.probe ?? defaultProbe
  const rewrite = deps.rewrite ?? rewriteInProcess

  // Check for rtk binary at creation time (not per-call)
  const hasRtk = which(binaryPath) !== null
  // Cache the one-time probe and unpack it once; never re-probe or re-read per call.
  const probeResult: RtkProbeResult = hasRtk ? probe(binaryPath) : { capability: "unknown", version: null }
  const { capability, version } = probeResult
  // Resolve the fail-open switch once per instance: the config flag and the
  // MATRIXX_RTK_IN_PROCESS=0 kill switch both restore the exact spawn path.
  const inProcessDisabled =
    rtkConfig?.in_process_rewrite === false || process.env.MATRIXX_RTK_IN_PROCESS === "0"

  if (!hasRtk) {
    log(`[rtk-bash-rewriter] rtk binary not found at '${binaryPath}'. Hook will pass through all commands.`)
  }

  return {
    "tool.execute.before": async (
      input: { tool: string; sessionID: string; callID: string },
      output: { args: Record<string, unknown>; message?: string }
    ): Promise<void> => {
      // Only intercept the shell tool (bash V1 alias / shell V2 name; not interactive-bash)
      if (!isShellTool(input.tool)) {
        return
      }

      // If rtk not available, pass through silently
      if (!hasRtk) {
        return
      }

      const command = output.args.command as string | undefined
      if (!command) {
        return
      }

      // The binary exposes no rewrite registry, so a spawn cannot produce a rewrite.
      if (capability === "passthrough") {
        return
      }

      // Skip the subprocess for command classes rtk never rewrites. An unknown
      // capability keeps the legacy always-spawn path.
      if (capability === "rewrite" && isPassthroughOnly(command)) {
        return
      }

      // Try the in-process table first; any miss falls through to the spawn
      // path below, which stays authoritative. A throwing seam must never
      // escape `tool.execute.before` — it fails open to the spawn block.
      if (capability === "rewrite" && !inProcessDisabled) {
        let inProcess: string | null = null
        try {
          inProcess = rewrite(command, version)
        } catch (error) {
          log(`[rtk-bash-rewriter] In-process rewrite failed: ${error}`)
        }
        if (inProcess !== null && inProcess !== command) {
          output.args.command = inProcess
          log("[rtk-bash-rewriter] Command rewritten in-process", { changed: true, length: command.length })
          return
        }
      }

      try {
        const proc = spawn([binaryPath, RTK_REWRITE_COMMAND, command])

        // Wait for exit
        const exitCode = await proc.exited
        // Exit codes: 0=success, 1=no RTK equivalent, 2=deny, 3=rewrite available
        // We accept both 0 and 3 as successful rewrites
        if (exitCode !== 0 && exitCode !== 3) {
          // Exit codes 1/2 = passthrough (no blocking)
          return
        }

        const rewritten = await new Response(proc.stdout).text()
        const trimmed = rewritten.trim()

        // Only mutate if rewrite produced a different command
        if (trimmed && trimmed !== command) {
          output.args.command = trimmed
          log("[rtk-bash-rewriter] Command rewritten", { changed: true, length: command.length })
        }
      } catch (error) {
        // Silent passthrough on any error
        log(`[rtk-bash-rewriter] Rewrite failed: ${error}`)
      }
    },
  }
}
