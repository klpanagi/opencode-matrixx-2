import { describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { type CliDeps, runCli } from "../../src/cli/index"
import type { SetupOptions, SetupResult } from "../../src/cli/setup/steps"

describe("CLI module exports", () => {
  test("main function is exported", async () => {
    const cli = await import("../../src/cli/index")
    expect(cli.main).toBeDefined()
    expect(typeof cli.main).toBe("function")
  })

  test("runCli is exported", async () => {
    const cli = await import("../../src/cli/index")
    expect(cli.runCli).toBeDefined()
    expect(typeof cli.runCli).toBe("function")
  })
})

describe("CLI skill command", () => {
  test("runSkillCommand is exported from the skill module", async () => {
    const skill = await import("../../src/cli/skill/index")
    expect(typeof skill.runSkillCommand).toBe("function")
  })

  test("runSkillCommand returns a usage exit code without exiting the process", async () => {
    const { runSkillCommand } = await import("../../src/cli/skill/index")
    //#given a bogus skill subcommand
    //#when dispatching it with silent sinks
    const code = await runSkillCommand(["bogus"], { stdout: () => {}, stderr: () => {} })

    //#then the caller receives exit code 2
    expect(code).toBe(2)
  })

  test("main dispatches the skill command and exits 0 for an empty list", () => {
    //#given an empty packs root
    const root = mkdtempSync(path.join(tmpdir(), "matrixx-cli-skill-"))
    try {
      //#when running the CLI as a subprocess
      const result = Bun.spawnSync({
        cmd: [process.execPath, "src/cli/index.ts", "skill", "list", "--root", root],
        cwd: path.resolve(import.meta.dir, "../.."),
        stdout: "pipe",
        stderr: "pipe",
      })

      //#then the wired command succeeds and prints the hint
      expect(result.exitCode).toBe(0)
      expect(result.stdout.toString()).toContain("No skill packs installed")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

const okResult = (): SetupResult => ({
  ok: true,
  configPath: "/tmp/matrixx.jsonc",
  opencodeConfigPath: "/tmp/opencode.jsonc",
  outcomes: [],
  doctorOk: true,
})

function harness(overrides: Partial<CliDeps> = {}): { deps: CliDeps; lines: string[]; errs: string[] } {
  const lines: string[] = []
  const errs: string[] = []
  return {
    lines,
    errs,
    deps: {
      isTTY: true,
      stdout: (line: string) => lines.push(line),
      stderr: (line: string) => errs.push(line),
      ...overrides,
    },
  }
}

describe("CLI runCli setup flags", () => {
  test("maps every boolean setup flag onto SetupOptions", async () => {
    //#given a TTY with all setup flags supplied
    const calls: SetupOptions[] = []
    const { deps } = harness({
      executeSetup: async (opts) => {
        calls.push(opts)
        return okResult()
      },
    })

    //#when running setup with all flags
    const code = await runCli(
      ["bun", "cli", "setup", "--dry-run", "--yes", "--no-install", "--install-optional", "--prewarm", "--local"],
      deps,
    )

    //#then the parsed options match exactly
    expect(code).toBe(0)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual({
      dryRun: true,
      yes: true,
      skipPresets: false,
      noInstall: true,
      installOptional: true,
      prewarm: true,
      local: true,
      nonInteractive: false,
    })
  })

  test("non-TTY stdin forces nonInteractive but never implies consent", async () => {
    //#given a non-TTY stdin and no --yes flag
    const calls: SetupOptions[] = []
    const { deps } = harness({
      isTTY: false,
      executeSetup: async (opts) => {
        calls.push(opts)
        return okResult()
      },
    })

    //#when running setup
    await runCli(["bun", "cli", "setup"], deps)

    //#then the run is non-interactive but not consented
    expect(calls[0].nonInteractive).toBe(true)
    expect(calls[0].yes).toBe(false)
  })

  test("non-TTY stdin with --yes is explicit consent", async () => {
    //#given a non-TTY stdin and an explicit --yes flag
    const calls: SetupOptions[] = []
    const { deps } = harness({
      isTTY: false,
      executeSetup: async (opts) => {
        calls.push(opts)
        return okResult()
      },
    })

    //#when running setup --yes
    await runCli(["bun", "cli", "setup", "--yes"], deps)

    //#then both flags are set
    expect(calls[0].nonInteractive).toBe(true)
    expect(calls[0].yes).toBe(true)
  })
})

describe("CLI runCli install alias", () => {
  test("install delegates to setup once and never double-writes through executeInstall", async () => {
    //#given tracked install/setup handlers
    const setupCalls: SetupOptions[] = []
    let installCalls = 0
    const { deps, lines } = harness({
      executeInstall: async () => {
        installCalls += 1
        return "INSTALL_OUTPUT"
      },
      executeSetup: async (opts) => {
        setupCalls.push(opts)
        return okResult()
      },
    })

    //#when running the install alias with flags
    const code = await runCli(["bun", "cli", "install", "--yes", "--no-install"], deps)

    //#then only setup runs, with the setup flag mapping plus skipPresets
    expect(code).toBe(0)
    expect(installCalls).toBe(0)
    expect(setupCalls).toEqual([
      {
        dryRun: false,
        yes: true,
        skipPresets: true,
        noInstall: true,
        installOptional: false,
        prewarm: false,
        local: false,
        nonInteractive: false,
      },
    ])
    //#and the alias notice prints exactly once, without a separate install banner
    expect(lines.filter((line) => line.includes('"install" is now an alias'))).toHaveLength(1)
    expect(lines.some((line) => line.includes("INSTALL_OUTPUT"))).toBe(false)
  })
})

describe("CLI runCli exit codes", () => {
  test("setup returns 1 when result.ok is false and 0 when true", async () => {
    //#given handlers that fail then succeed
    const { deps: failDeps } = harness({ executeSetup: async () => ({ ...okResult(), ok: false }) })
    const { deps: okDeps } = harness({ executeSetup: async () => okResult() })

    //#when running setup twice
    const failCode = await runCli(["bun", "cli", "setup"], failDeps)
    const okCode = await runCli(["bun", "cli", "setup"], okDeps)

    //#then exit codes track result.ok
    expect(failCode).toBe(1)
    expect(okCode).toBe(0)
  })
})

describe("CLI runCli help and leniency", () => {
  test("--help lists real commands, documents --install-optional, and drops the v2-v2 typo", async () => {
    //#given silent deps
    const { deps, lines } = harness()

    //#when asking for help
    const code = await runCli(["bun", "cli", "--help"], deps)

    //#then help text is correct
    const out = lines.join("\n")
    expect(code).toBe(0)
    expect(out).toContain("setup")
    expect(out).toContain("--install-optional")
    expect(out).not.toContain("v2-v2")
    for (const command of ["doctor", "install", "setup", "skill", "version", "help"]) {
      expect(out).toContain(command)
    }
  })

  test("unknown flags are collected and ignored without throwing", async () => {
    //#given a bogus flag
    const { deps } = harness({ executeSetup: async () => okResult() })

    //#when running setup with --wat
    const code = await runCli(["bun", "cli", "setup", "--wat"], deps)

    //#then it still succeeds
    expect(code).toBe(0)
  })
})

describe("CLI runCli non-interactive sources", () => {
  test("--no-tui makes setup non-interactive without implying consent", async () => {
    //#given a TTY where --no-tui is passed explicitly
    const calls: SetupOptions[] = []
    const { deps } = harness({
      executeSetup: async (opts) => {
        calls.push(opts)
        return okResult()
      },
    })

    //#when running setup --no-tui
    await runCli(["bun", "cli", "setup", "--no-tui"], deps)

    //#then it runs non-interactively but has no consent
    expect(calls[0].nonInteractive).toBe(true)
    expect(calls[0].yes).toBe(false)
  })
});
