import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DoctorReport } from "../../../src/cli/doctor/types";
import { runCli } from "../../../src/cli/index";
import type { SpawnResult } from "../../../src/cli/setup/dep-install";
import { executeSetup, type SetupOptions, type SetupResult } from "../../../src/cli/setup/index";
import type { Ui } from "../../../src/cli/setup/ui";
import { parseJsoncSafe } from "../../../src/shared/text/jsonc-parser";

const REQUIRED_NAMES = ["bun", "opencode", "git"];
const OPTIONAL_NAMES = ["headroom", "rtk", "dcp", "gitleaks", "ast-grep", "playwright", "markitdown"];
const ALIAS_NOTICE_FRAGMENT = 'Note: "install" is now an alias for "setup"';
let sandbox: string;
let configDir: string;
let prevHome: string | undefined;
let prevXdg: string | undefined;
let prevOpencodeDir: string | undefined;
let prevCwd: string;
function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), "guided-install-"));
  prevHome = process.env.HOME;
  prevXdg = process.env.XDG_CONFIG_HOME;
  prevOpencodeDir = process.env.OPENCODE_CONFIG_DIR;
  prevCwd = process.cwd();
  configDir = join(sandbox, ".config", "opencode");
  process.env.HOME = sandbox;
  process.env.XDG_CONFIG_HOME = join(sandbox, ".config");
  process.env.OPENCODE_CONFIG_DIR = configDir;
  // cwd decides whether the plugin entry is a published package or a file:// checkout.
  process.chdir(sandbox);
});

afterEach(() => {
  process.chdir(prevCwd);
  restoreEnv("HOME", prevHome);
  restoreEnv("XDG_CONFIG_HOME", prevXdg);
  restoreEnv("OPENCODE_CONFIG_DIR", prevOpencodeDir);
  rmSync(sandbox, { recursive: true, force: true });
});

const silentUi: Ui = {
  confirm: async () => true,
  text: async (args) => args.initialValue ?? "",
  select: async (args) => (args.initialValue ?? "") as never,
  multiselect: async () => [],
  note() {},
  spinner: () => ({ start() {}, stop() {}, cancel() {}, error() {}, message() {}, clear() {} }),
  intro() {},
  outro() {},
  warn() {},
};

const passedDoctor = async (): Promise<DoctorReport> => ({
  timestamp: new Date().toISOString(),
  checks: [{ name: "plugin", status: "pass", message: "ok", category: "installation" }],
  summary: { total: 1, passed: 1, warnings: 0, failed: 0 },
});
function makeRunner() {
  const calls: string[][] = [];
  const runner = async (argv: string[]): Promise<SpawnResult> => {
    calls.push(argv);
    return { code: 0, stdout: "", stderr: "", timedOut: false };
  };
  return { runner, calls };
}
function statuses(missing: string[] = []) {
  const dep = (name: string, required: boolean) => ({ name, required, found: !missing.includes(name), installHint: `${name}-hint` });
  return () => ({ required: REQUIRED_NAMES.map((name) => dep(name, true)), optional: OPTIONAL_NAMES.map((name) => dep(name, false)) });
}
function setupDeps(missing: string[] = []) {
  const { runner, calls } = makeRunner();
  return { calls, deps: { runner, statuses: statuses(missing), ui: silentUi, doctor: passedDoctor } };
}
const baseOpts = (overrides: Partial<SetupOptions> = {}): SetupOptions => ({ dryRun: false, yes: true, deps: setupDeps().deps, ...overrides });
const text = (path: string): string => (existsSync(path) ? readFileSync(path, "utf-8") : "");
const readPlugins = (path: string): string[] => parseJsoncSafe<{ plugin?: string[] }>(text(path)).data?.plugin ?? [];
const backups = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((file) => file.includes(".bak.")) : []);

// Backup names use millisecond timestamps, so two runs can collide; age every backup
// to epoch to observe deterministically whether the second run wrote one again.
function ageBackups(dir: string): void {
  for (const file of backups(dir)) utimesSync(join(dir, file), 0, 0);
}
function rewrittenBackups(dir: string): string[] {
  return backups(dir).filter((file) => statSync(join(dir, file)).mtimeMs > 0);
}

describe("guided install integration — fresh non-interactive install", () => {
  test("records the ast-grep install and skips dcp", async () => {
    //#given a pristine sandbox where only ast-grep is missing
    const { calls, deps } = setupDeps(["ast-grep"]);
    //#when running the real setup non-interactively
    const result = await executeSetup({ dryRun: false, yes: true, deps });
    //#then only the missing tool is installed
    expect(result.ok).toBe(true);
    const argv = calls.flat().join(" ");
    expect(argv).toContain("@ast-grep/cli");
    expect(argv).not.toContain("@tarquinen/opencode-dcp");
  });
  test("writes documents_backend auto and registers the plugin, then checks the .jsonc paths", async () => {
    //#given a pristine sandbox with no config
    const deps = setupDeps().deps;
    //#when running setup non-interactively
    const result = await executeSetup({ dryRun: false, yes: true, deps });
    //#then the written config carries documents_backend auto and the plugin entry
    const config = parseJsoncSafe<{ tool_gating?: { documents_backend?: string } }>(text(result.configPath));
    expect(config.data?.tool_gating?.documents_backend).toBe("auto");
    expect(readPlugins(result.opencodeConfigPath).some((entry) => /opencode-matrixx/.test(entry))).toBe(true);
    //#then both configs should land at the documented .jsonc paths
    expect([existsSync(join(configDir, "matrixx.jsonc")), existsSync(join(configDir, "opencode.jsonc"))]).toEqual([true, true]);
  });
});

describe("guided install integration — dry run", () => {
  test("writes no config and never calls the runner", async () => {
    //#given a pristine sandbox and a satisfied dependency report
    const { calls, deps } = setupDeps();
    //#when running with dry-run
    const result = await executeSetup({ dryRun: true, yes: true, deps });
    //#then nothing is written and no process is spawned
    expect(result.ok).toBe(true);
    expect(existsSync(join(configDir, "matrixx.jsonc"))).toBe(false);
    expect(existsSync(join(configDir, "matrixx.json"))).toBe(false);
    expect(existsSync(join(configDir, "opencode.jsonc"))).toBe(false);
    expect(existsSync(join(configDir, "opencode.json"))).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe("guided install integration — existing opencode config", () => {
  test("keeps the user comment and plugin order when appending the matrixx entry", async () => {
    //#given an existing opencode.jsonc with a comment and a user plugin
    mkdirSync(configDir, { recursive: true });
    const path = join(configDir, "opencode.jsonc");
    writeFileSync(path, '{\n  // user note\n  "plugin": ["user-plugin-a"]\n}\n');
    //#when installing
    await executeSetup(baseOpts());
    //#then the comment survives and the matrixx entry is appended after existing order
    expect(readFileSync(path, "utf-8")).toContain("// user note");
    const plugins = readPlugins(path);
    expect(plugins[0]).toBe("user-plugin-a");
    expect(plugins[1]).toMatch(/opencode-matrixx/);
  });
});

describe("guided install integration — idempotency", () => {
  test("a second run adds no duplicate plugin, changes no bytes, and adds no backup", async () => {
    //#given an existing matrixx.jsonc and opencode.jsonc
    mkdirSync(configDir, { recursive: true });
    const matrixxPath = join(configDir, "matrixx.jsonc");
    writeFileSync(matrixxPath, '{\n  // keep\n  "tool_gating": { "documents_backend": "builtin" }\n}\n');
    writeFileSync(join(configDir, "opencode.jsonc"), '{ "plugin": ["user-plugin-a"] }\n');
    //#when running twice
    await executeSetup(baseOpts());
    const bytesAfterFirst = readFileSync(matrixxPath, "utf-8");
    const backupsAfterFirst = backups(configDir).length;
    ageBackups(configDir);
    await executeSetup(baseOpts());
    //#then the plugin list holds one matrixx entry, config bytes are stable, backups do not grow
    expect(readPlugins(join(configDir, "opencode.jsonc")).filter((e) => /opencode-matrixx/.test(e))).toHaveLength(1);
    expect(readFileSync(matrixxPath, "utf-8")).toBe(bytesAfterFirst);
    expect(backups(configDir)).toHaveLength(backupsAfterFirst);
    expect(rewrittenBackups(configDir)).toEqual([]);
  });
});

describe("guided install integration — missing required dependency", () => {
  test("aborts without writing and runCli exits 1", async () => {
    //#given bun is reported missing
    const { deps } = setupDeps(["bun"]);
    //#when invoking setup directly
    const result = await executeSetup({ dryRun: false, yes: true, deps });
    //#then it aborts and writes nothing
    expect(result.ok).toBe(false);
    expect(existsSync(join(configDir, "matrixx.jsonc"))).toBe(false);
    expect(existsSync(join(configDir, "matrixx.json"))).toBe(false);
    expect(existsSync(join(configDir, "opencode.jsonc"))).toBe(false);
    expect(existsSync(join(configDir, "opencode.json"))).toBe(false);
    //#then the CLI surface maps the failure to exit code 1
    const code = await runCli(["bun", "cli", "setup", "--yes"], {
      executeSetup: () => executeSetup({ dryRun: false, yes: true, deps }),
      isTTY: false,
      stdout: () => {},
      stderr: () => {},
    });
    expect(code).toBe(1);
  });
});

describe("guided install integration — CLI wiring", () => {
  const okResult = (): SetupResult => ({
    ok: true,
    configPath: join(configDir, "matrixx.jsonc"),
    opencodeConfigPath: join(configDir, "opencode.jsonc"),
    outcomes: [],
    doctorOk: true,
  });
  test("setup forwards parsed flags to executeSetup and returns 0", async () => {
    //#given a TTY and a recording setup seam
    const seen: SetupOptions[] = [];
    //#when running setup --yes --no-install
    const code = await runCli(["bun", "cli", "setup", "--yes", "--no-install"], {
      executeSetup: async (opts) => {
        seen.push(opts);
        return okResult();
      },
      isTTY: true,
      stdout: () => {},
      stderr: () => {},
    });
    //#then the seam receives the mapped options and the command succeeds
    expect(code).toBe(0);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ yes: true, noInstall: true, dryRun: false, nonInteractive: false });
  });
  test("install delegates to setup and prints the alias notice once", async () => {
    //#given both seams wired and captured stdout
    const lines: string[] = [];
    let setupCalls = 0;
    let installCalls = 0;
    //#when running the install alias with --yes
    const code = await runCli(["bun", "cli", "install", "--yes"], {
      executeInstall: async () => {
        installCalls += 1;
        return "registered";
      },
      executeSetup: async () => {
        setupCalls += 1;
        return okResult();
      },
      isTTY: true,
      stdout: (line) => lines.push(line),
      stderr: (line) => lines.push(line),
    });
    //#then setup runs once, the legacy installer never runs, exit is 0, and the notice appears exactly once
    expect(code).toBe(0);
    expect(setupCalls).toBe(1);
    expect(installCalls).toBe(0);
    expect(lines.join("\n").split(ALIAS_NOTICE_FRAGMENT)).toHaveLength(2);
  });
});
