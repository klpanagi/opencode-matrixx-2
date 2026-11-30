#!/usr/bin/env bun
/**
 * Matrixx CLI — `bunx opencode-matrixx-v2 <command>`
 *
 * Commands:
 *   doctor    - Environment diagnostics and health checks
 *   install   - Compatibility alias for setup (plugin registration folded in)
 *   setup     - Setup wizard for deps + matrixx.jsonc generation
 *   skill     - Manage external skill packs (add | remove | list)
 *   version   - Display version information
 *   help      - Display help information
 */

import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { executeDoctor } from "./doctor"
import { executeInstall, type InstallOptions } from "./install"
import { executeSetup, type SetupOptions, type SetupResult } from "./setup"
import { runSkillCommand } from "./skill"

function getVersion(): string {
  try {
    const thisDir = dirname(fileURLToPath(import.meta.url))
    const candidates = [
      join(thisDir, "../../package.json"),
      join(thisDir, "../package.json"),
      "package.json",
    ]
    for (const p of candidates) {
      try {
        const raw = readFileSync(p, "utf-8")
        const pkg = JSON.parse(raw)
        if (pkg.version && typeof pkg.version === "string") return pkg.version
      } catch {}
    }
  } catch {}
  return "2.6.0"
}

const VERSION = getVersion()

const ALIAS_NOTICE =
  'Note: "install" is now an alias for "setup"; the plugin registration it used to do alone is folded into setup.'

function printHelp(write: (line: string) => void): void {
  write(`
Matrixx CLI v${VERSION}

Usage: bunx opencode-matrixx-v2 <command> [options]
       bunx opencode-matrixx-v2 setup

Commands:
  doctor     Environment diagnostics and health checks
  install    Alias for setup (kept for compatibility)
  setup      Setup wizard for deps + matrixx.jsonc generation
  skill      Manage external skill packs (add | remove | list)
  version    Display version information
  help       Display this help message

Options:
  --help, -h        Show help for any command
  --yes, -y         (setup) Non-interactive defaults (no prompts)
  --dry-run         (setup) Preview changes without writing; (skill add) verify without writing
  --skip-presets    (setup) Skip model preset generation (headless/CI)
  --no-install      (setup) Do not install any dependencies
  --install-optional (setup) Also install optional dependencies
  --prewarm         (setup) Warm the MarkItDown cache after setup
  --local           (setup|install) Use local repo file:// path (dev only)
  --no-tui          (install) Run in non-interactive mode (CI/CD)
  --verbose         (install) Display detailed logs
  --json            (doctor) Output results as JSON; (skill) emit machine-readable output
  --category        (doctor) Check specific category only
  --all             (skill add) Install every catalog pack
  --version         (skill add|remove) Pin a pack version
  --force           (skill add|remove) Replace or remove regardless of state
  --allow-network   (skill add) Consent to packs that use the network
  --allow-api-keys  (skill add) Consent to packs that require provider API keys
  --root            (skill) Override the skill-pack install root

Skill packs:
  ui-ux-pro-max  Core design-intelligence search skill (Python)
  design-system  Tokens, themes, and component scaffolds (Node)
  brand          Brand identity and voice guidance (Node)
  slides         Presentation deck guidance (reference only)
  banner-design  Banner composition guidance (reference only)
  ui-styling     CSS/Tailwind/font helpers (needs --allow-network)
  design         API-backed design review (needs --allow-network --allow-api-keys)

Doctor categories:
  installation   Plugin registration and OpenCode version
  configuration  Config file validation
  authentication Provider API key status
  dependencies   Runtime dependencies (Bun, Node, Git, Python)
  tools          Optional tools (ast-grep, Gitleaks, PyMuPDF, Playwright)

Subscription flags (install):
  --claude=<yes|no|max20>
  --openai=<yes|no>
  --gemini=<yes|no>
  --copilot=<yes|no>
  --opencode-zen=<yes|no>
  --zai-coding-plan=<yes|no>
    `)
}

interface ParsedArgs {
  command: string
  help: boolean
  json: boolean
  category?: string
  noTui: boolean
  verbose: boolean
  local: boolean
  yes: boolean
  dryRun: boolean
  skipPresets: boolean
  noInstall: boolean
  installOptional: boolean
  prewarm: boolean
  claude?: "yes" | "no" | "max20"
  openai?: "yes" | "no"
  gemini?: "yes" | "no"
  copilot?: "yes" | "no"
  opencodeZen?: "yes" | "no"
  zaiCodingPlan?: "yes" | "no"
  extra: string[]
}

function parseArgs(argv: string[]): ParsedArgs {
  const result: ParsedArgs = {
    command: "",
    help: false,
    json: false,
    noTui: false,
    verbose: false,
    local: false,
    yes: false,
    dryRun: false,
    skipPresets: false,
    noInstall: false,
    installOptional: false,
    prewarm: false,
    extra: [],
  }

  let args = argv.slice(2)
  if (args.length === 0) {
    result.help = true
    return result
  }

  result.command = args[0]
  if (result.command === "--help" || result.command === "-h") {
    result.help = true
    return result
  }
  args = args.slice(1)

  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === "--help" || a === "-h") {
      result.help = true
    } else if (a === "--json") {
      result.json = true
    } else if (a === "--yes" || a === "-y") {
      result.yes = true
    } else if (a === "--dry-run") {
      result.dryRun = true
    } else if (a === "--skip-presets") {
      result.skipPresets = true
    } else if (a === "--no-install") {
      result.noInstall = true
    } else if (a === "--install-optional") {
      result.installOptional = true
    } else if (a === "--prewarm") {
      result.prewarm = true
    } else if (a === "--no-tui") {
      result.noTui = true
    } else if (a === "--local") {
      result.local = true
    } else if (a === "--verbose") {
      result.verbose = true
    } else if (a.startsWith("--category=")) {
      result.category = a.slice("--category=".length)
    } else if (a === "--category" && i + 1 < args.length) {
      result.category = args[++i]
    } else if (a.startsWith("--claude=")) {
      const v = a.slice("--claude=".length) as "yes" | "no" | "max20"
      if (["yes", "no", "max20"].includes(v)) result.claude = v
    } else if (a.startsWith("--openai=")) {
      const v = a.slice("--openai=".length) as "yes" | "no"
      if (["yes", "no"].includes(v)) result.openai = v
    } else if (a.startsWith("--gemini=")) {
      const v = a.slice("--gemini=".length) as "yes" | "no"
      if (["yes", "no"].includes(v)) result.gemini = v
    } else if (a.startsWith("--copilot=")) {
      const v = a.slice("--copilot=".length) as "yes" | "no"
      if (["yes", "no"].includes(v)) result.copilot = v
    } else if (a.startsWith("--opencode-zen=")) {
      const v = a.slice("--opencode-zen=".length) as "yes" | "no"
      if (["yes", "no"].includes(v)) result.opencodeZen = v
    } else if (a.startsWith("--zai-coding-plan=")) {
      const v = a.slice("--zai-coding-plan=".length) as "yes" | "no"
      if (["yes", "no"].includes(v)) result.zaiCodingPlan = v
    } else {
      result.extra.push(a)
    }
  }

  return result
}

/** Injectable seams so tests can run the CLI without touching network, HOME, or a TTY. */
export interface CliDeps {
  executeSetup?: (opts: SetupOptions) => Promise<SetupResult>
  executeInstall?: (opts: InstallOptions) => Promise<string>
  /** Overrides `process.stdin.isTTY`; non-TTY forces non-interactive + yes. */
  isTTY?: boolean
  stdout?: (line: string) => void
  stderr?: (line: string) => void
}

function toSetupOptions(args: ParsedArgs, isTTY: boolean): SetupOptions {
  const nonInteractive = !isTTY
  return {
    dryRun: args.dryRun,
    yes: nonInteractive ? true : args.yes,
    skipPresets: args.skipPresets,
    noInstall: args.noInstall,
    installOptional: args.installOptional,
    prewarm: args.prewarm,
    local: args.local,
    nonInteractive,
  }
}

/**
 * Parse argv and run the requested command, returning the process exit code.
 * Never calls `process.exit`; the entry point does that so tests stay in-process.
 */
export async function runCli(argv: string[], deps: CliDeps = {}): Promise<number> {
  const out = deps.stdout ?? ((line: string) => console.log(line))
  const err = deps.stderr ?? ((line: string) => console.error(line))
  const isTTY = deps.isTTY ?? Boolean(process.stdin.isTTY)
  const setup = deps.executeSetup ?? executeSetup
  const install = deps.executeInstall ?? executeInstall

  const args = parseArgs(argv)

  if (args.command === "skill") {
    return runSkillCommand(argv.slice(3))
  }

  if (!args.command || args.command === "help" || args.help) {
    printHelp(out)
    return 0
  }

  if (args.command === "version") {
    out(VERSION)
    return 0
  }

  if (args.command === "doctor") {
    out(
      await executeDoctor({
        category: args.category,
        json: args.json,
      }),
    )
    return 0
  }

  if (args.command === "install") {
    const output = await install({
      noTui: args.noTui,
      verbose: args.verbose,
      local: args.local,
      claude: args.claude,
      openai: args.openai,
      gemini: args.gemini,
      copilot: args.copilot,
      opencodeZen: args.opencodeZen,
      zaiCodingPlan: args.zaiCodingPlan,
    })
    out(output)
    out(ALIAS_NOTICE)
    const opts = toSetupOptions(args, isTTY)
    const result = await setup({ ...opts, skipPresets: true, yes: opts.yes })
    return result.ok ? 0 : 1
  }

  if (args.command === "setup") {
    const result = await setup(toSetupOptions(args, isTTY))
    return result.ok ? 0 : 1
  }

  err(`Unknown command: ${args.command}\n`)
  printHelp(out)
  return 1
}

async function main(argv: string[] = process.argv): Promise<void> {
  const code = await runCli(argv)
  if (code !== 0) {
    process.exit(code)
  }
}

export { main, runSkillCommand }
export default main

if (import.meta.main) {
  main().catch((error) => {
    console.error("Fatal error:", error)
    process.exit(1)
  })
}
