/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const REPO_ROOT = join(import.meta.dir, "../..")
const SCRIPT = join(REPO_ROOT, "install.sh")
const PKG = "opencode-matrixx-v2"

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
  }
})

interface Sandbox {
  bin: string
  home: string
  log: string
}

type RunResult = { status: number; stdout: string; stderr: string }

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

function writeExecutable(path: string, lines: string[]): void {
  writeFileSync(path, `${lines.join("\n")}\n`)
  chmodSync(path, 0o755)
}

/** PATH holds only `bin` so a host Bun (/usr/bin/bun) can never leak in; `dirname`/`bash` are symlinked. */
function makeSandbox(): Sandbox {
  const root = mkdtempSync(join(tmpdir(), "install-sh-"))
  tempDirs.push(root)
  const bin = join(root, "bin")
  const home = join(root, "home")
  mkdirSync(bin)
  mkdirSync(home)
  symlinkSync("/usr/bin/dirname", join(bin, "dirname"))
  symlinkSync("/bin/bash", join(bin, "bash"))
  const sb: Sandbox = { bin, home, log: join(root, "shim.log") }
  writeExecutable(join(bin, "uname"), ["#!/usr/bin/env bash", "echo Linux"])
  return sb
}

/** Writes an executable that records "<name>\t<joined argv>" to the sandbox log. */
function writeLoggingShim(sb: Sandbox, name: string, extra: string[] = []): void {
  writeExecutable(join(sb.bin, name), [
    "#!/usr/bin/env bash",
    `printf '${name}\\t%s\\n' "$*" >> ${shellQuote(sb.log)}`,
    ...extra,
    "exit 0",
  ])
}

function readLog(sb: Sandbox): string {
  try {
    return readFileSync(sb.log, "utf8")
  } catch {
    return ""
  }
}

/** Runs install.sh with a locked-down env: only PATH/HOME + explicit MATRIXX_* vars. */
function runScript(sb: Sandbox, args: string[] = [], extraEnv: Record<string, string> = {}): RunResult {
  const env: Record<string, string> = { PATH: sb.bin, HOME: sb.home, ...extraEnv }
  try {
    const stdout = execFileSync("/bin/bash", [SCRIPT, ...args], {
      encoding: "utf8",
      env,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 20000,
    })
    return { status: 0, stdout, stderr: "" }
  } catch (error) {
    const failure = error as { status?: number | null; stdout?: string; stderr?: string }
    return { status: failure.status ?? 1, stdout: failure.stdout ?? "", stderr: failure.stderr ?? "" }
  }
}

describe("install.sh", () => {
  test("non-TTY run with no flags forwards no --yes", () => {
    //#given bun and bunx shims on PATH and no stdin attached
    const sb = makeSandbox()
    writeLoggingShim(sb, "bun")
    writeLoggingShim(sb, "bunx")

    //#when the script runs with --dry-run and no --yes
    const result = runScript(sb, ["--dry-run"])

    //#then piping never implies consent: no --yes is appended
    expect(result.status).toBe(0)
    const log = readLog(sb)
    expect(log).toContain(`bunx\t${PKG} setup --dry-run`)
    expect(log).not.toContain("--yes")
  })

  test("explicit --yes is not duplicated", () => {
    //#given bun/bunx shims and an explicit --yes flag
    const sb = makeSandbox()
    writeLoggingShim(sb, "bun")
    writeLoggingShim(sb, "bunx")

    //#when the script runs
    const result = runScript(sb, ["--dry-run", "--yes"])

    //#then exactly one --yes reaches bunx
    expect(result.status).toBe(0)
    const log = readLog(sb)
    expect(log.split("--yes").length - 1).toBe(1)
    expect(log).toContain(`bunx\t${PKG} setup --dry-run --yes`)
  })

  test("MATRIXX_LOCAL=1 execs the local matrixx.ts via bun", () => {
    //#given the repo has the local entrypoints and a bun shim
    const sb = makeSandbox()
    writeLoggingShim(sb, "bun")
    writeLoggingShim(sb, "bunx")
    expect(existsSync(join(REPO_ROOT, "bin/matrixx.ts")) && existsSync(join(REPO_ROOT, "src/index.ts"))).toBe(true)

    //#when MATRIXX_LOCAL=1 is set
    const result = runScript(sb, [], { MATRIXX_LOCAL: "1" })

    //#then bun runs the repository source path (never bunx)
    expect(result.status).toBe(0)
    const log = readLog(sb)
    expect(log).toContain(`bun\t${join(REPO_ROOT, "bin/matrixx.ts")} setup`)
    expect(log).not.toContain("--yes")
    expect(log).not.toContain("bunx")
  })

  test("--local flag execs the local matrixx.ts via bun", () => {
    //#given bun/bunx shims and the --local flag
    const sb = makeSandbox()
    writeLoggingShim(sb, "bun")
    writeLoggingShim(sb, "bunx")

    //#when the script runs with --local
    const result = runScript(sb, ["--local"])

    //#then it takes the local source path, forwarding the flag
    expect(result.status).toBe(0)
    expect(readLog(sb)).toContain(`bun\t${join(REPO_ROOT, "bin/matrixx.ts")} setup --local`)
  })

  test("windows-like uname exits 1 pointing at bunx setup", () => {
    //#given a uname shim reporting MINGW64
    const sb = makeSandbox()
    writeExecutable(join(sb.bin, "uname"), ["#!/usr/bin/env bash", "echo MINGW64_NT-10.0", "exit 0"])

    //#when the script runs
    const result = runScript(sb)

    //#then it refuses and tells the user to use bunx setup
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`bunx ${PKG} setup`)
  })

  test("bun absent with MATRIXX_NO_BUN_INSTALL=1 fails without curl", () => {
    //#given no bun on PATH but a curl shim that would record invocation
    const sb = makeSandbox()
    writeLoggingShim(sb, "curl")

    //#when the install is opted out of installing Bun
    const result = runScript(sb, [], { MATRIXX_NO_BUN_INSTALL: "1" })

    //#then it fails fast and never touches the network
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("https://bun.sh")
    expect(readLog(sb)).not.toContain("curl")
  })

  test("bun absent installs Bun with the single bun.sh URL then execs bunx", () => {
    //#given no bun, a curl shim that drops a fake bun into $HOME/.bun/bin
    const sb = makeSandbox()
    const bunDir = join(sb.home, ".bun", "bin")
    mkdirSync(bunDir, { recursive: true })
    writeExecutable(join(bunDir, "bun"), ["#!/usr/bin/env bash", "exit 0"])
    writeLoggingShim(sb, "curl", [`printf '#!/usr/bin/env bash\\nexit 0\\n' > ${shellQuote(join(bunDir, "bun"))}`])
    writeLoggingShim(sb, "bunx")

    //#when the script runs
    const result = runScript(sb)

    //#then curl was called with exactly the bun.sh argv and the flow continued
    expect(result.status).toBe(0)
    const log = readLog(sb)
    const curlLine = log.split("\n").find((line) => line.startsWith("curl\t"))
    expect(curlLine).toBe("curl\t-fsSL https://bun.sh/install")
    expect(log).toContain(`bunx\t${PKG} setup`)
  })

  test("script parses cleanly and never escalates with sudo", () => {
    //#given the script file on disk
    const text = readFileSync(SCRIPT, "utf8")

    //#when bash parses it without executing
    const result = execFileSync("/bin/bash", ["-n", SCRIPT], { encoding: "utf8" })

    //#then syntax is valid and no sudo appears
    expect(result).toBe("")
    expect(/\bsudo\b/.test(text)).toBe(false)
  })

  test("script is executable", () => {
    //#given the tracked mode of install.sh
    const mode = statSync(SCRIPT).mode

    //#when any execute bit is inspected
    //#then the file is mode 0755 (executable)
    expect(mode & 0o111).not.toBe(0)
  })
})
