import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DoctorReport } from "../../../src/cli/doctor/types";
import type { SpawnResult } from "../../../src/cli/setup/dep-install";
import { executeSetup } from "../../../src/cli/setup/index";
import type { SetupOptions, SetupResult } from "../../../src/cli/setup/index";
import type { SetupState } from "../../../src/cli/setup/types";
import type { Ui } from "../../../src/cli/setup/ui";
import { parseJsoncSafe } from "../../../src/shared/text/jsonc-parser";

const DCP_PLUGIN = "@tarquinen/opencode-dcp";
const OPTIONAL_NAMES = ["headroom", "rtk", "dcp", "gitleaks", "ast-grep", "playwright", "markitdown"];
const REQUIRED_NAMES = ["bun", "opencode", "git"];

let sandbox: string;
let configDir: string;
let prevHome: string | undefined;
let prevXdg: string | undefined;
let prevOpencodeDir: string | undefined;

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), "setup-orch-"));
  prevHome = process.env.HOME;
  prevXdg = process.env.XDG_CONFIG_HOME;
  prevOpencodeDir = process.env.OPENCODE_CONFIG_DIR;
  configDir = join(sandbox, ".config", "opencode");
  process.env.HOME = sandbox;
  process.env.XDG_CONFIG_HOME = join(sandbox, ".config");
  process.env.OPENCODE_CONFIG_DIR = configDir;
});

afterEach(() => {
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = prevXdg;
  if (prevOpencodeDir === undefined) delete process.env.OPENCODE_CONFIG_DIR;
  else process.env.OPENCODE_CONFIG_DIR = prevOpencodeDir;
  rmSync(sandbox, { recursive: true, force: true });
});

type Captured = {
  intro: string[];
  outro: string[];
  warn: string[];
  notes: { message: string; title?: string }[];
};

function makeUi(): { ui: Ui; captured: Captured } {
  const captured: Captured = { intro: [], outro: [], warn: [], notes: [] };
  const ui: Ui = {
    async confirm() {
      return false;
    },
    async text(args) {
      return args.initialValue ?? "";
    },
    async select(args) {
      return (args.initialValue ?? "") as never;
    },
    async multiselect() {
      return [];
    },
    note(message, title) {
      captured.notes.push({ message, title });
    },
    spinner() {
      return { start() {}, stop() {}, cancel() {}, error() {}, message() {}, clear() {} };
    },
    intro(message) {
      captured.intro.push(message);
    },
    outro(message) {
      captured.outro.push(message);
    },
    warn(message) {
      captured.warn.push(message);
    },
  };
  return { ui, captured };
}

type Call = { argv: string[]; timeoutMs: number };

function makeRunner(result: SpawnResult = { code: 0, stdout: "", stderr: "", timedOut: false }) {
  const calls: Call[] = [];
  const runner = async (argv: string[], opts: { timeoutMs: number }): Promise<SpawnResult> => {
    calls.push({ argv, timeoutMs: opts.timeoutMs });
    return result;
  };
  return { runner, calls };
}

function status(name: string, required: boolean, found: boolean) {
  return { name, required, found, installHint: found ? "" : `${name}-hint` };
}

type StatusFn = () => { required: ReturnType<typeof status>[]; optional: ReturnType<typeof status>[] };

function statuses(missingOptional: string[] = [], missingRequired: string[] = []): StatusFn {
  return () => ({
    required: REQUIRED_NAMES.map((name) => status(name, true, !missingRequired.includes(name))),
    optional: OPTIONAL_NAMES.map((name) => status(name, false, !missingOptional.includes(name))),
  });
}

function passedDoctor(): Promise<DoctorReport> {
  return Promise.resolve({
    timestamp: new Date().toISOString(),
    checks: [{ name: "plugin", status: "pass", message: "ok", category: "installation" }],
    summary: { total: 1, passed: 1, warnings: 0, failed: 0 },
  });
}

function readPlugins(path: string): string[] {
  const parsed = parseJsoncSafe<{ plugin?: string[] }>(readFileSync(path, "utf-8"));
  return parsed.data?.plugin ?? [];
}

function dcpPrompts(): Promise<SetupState & { installs: string[] }> {
  return Promise.resolve({
    taskSystem: true,
    headroom: { enabled: false },
    rtk: { enabled: false },
    dcp: { enabled: true },
    contextMode: false,
    documentsBackend: "auto",
    installs: [],
  });
}

function baseOpts(overrides: Partial<SetupOptions> = {}): SetupOptions {
  const { ui } = makeUi();
  const { runner } = makeRunner();
  return {
    dryRun: false,
    yes: true,
    skipPresets: true,
    deps: { ui, runner, statuses: statuses(), doctor: passedDoctor },
    ...overrides,
  };
}

describe("executeSetup required gate", () => {
  test("missing required dependency returns ok:false and writes nothing", async () => {
    //#given
    const { ui, captured } = makeUi();
    const { runner, calls } = makeRunner();

    //#when
    const result: SetupResult = await executeSetup({
      ...baseOpts(),
      deps: { ui, runner, statuses: statuses([], ["git"]), doctor: passedDoctor },
    });

    //#then
    expect(result.ok).toBe(false);
    expect(existsSync(join(configDir, "matrixx.jsonc"))).toBe(false);
    expect(existsSync(join(configDir, "matrixx.json"))).toBe(false);
    expect(captured.warn.join("\n")).toContain("git-hint");
    expect(captured.outro.join("\n")).toContain("missing required");
    expect(calls).toHaveLength(0);
  });
});

describe("executeSetup dry run", () => {
  test("writes nothing, records dry-run outcomes and a dry-run sync", async () => {
    //#given
    const { ui, captured } = makeUi();
    const { runner, calls } = makeRunner();

    //#when
    const result = await executeSetup({
      ...baseOpts(),
      dryRun: true,
      deps: { ui, runner, statuses: statuses(["ast-grep"]), doctor: passedDoctor },
    });

    //#then
    expect(result.ok).toBe(true);
    expect(result.outcomes.length).toBeGreaterThan(0);
    expect(result.outcomes.every((outcome) => outcome.status === "dry-run")).toBe(true);
    expect(calls).toHaveLength(0);
    expect(existsSync(join(configDir, "matrixx.jsonc"))).toBe(false);
    expect(existsSync(join(configDir, "matrixx.json"))).toBe(false);
    const output = captured.notes.map((note) => note.message).join("\n");
    expect(output).toContain("dry run");
  });
});

describe("executeSetup real write", () => {
  test("writes matrixx.jsonc with documents_backend=auto and registers the plugin, preserving comments", async () => {
    //#given
    mkdirSync(configDir, { recursive: true });
    writeFileSync(
      join(configDir, "matrixx.jsonc"),
      '{\n  // keep this comment\n  "tool_gating": { "documents_backend": "builtin" }\n}\n',
    );
    writeFileSync(join(configDir, "opencode.jsonc"), '{\n  // preserve me\n  "plugin": ["existing-plugin"]\n}\n');

    //#when
    const result = await executeSetup(baseOpts());

    //#then
    expect(result.ok).toBe(true);
    const matrixx = parseJsoncSafe<{ tool_gating?: { documents_backend?: string } }>(
      readFileSync(join(configDir, "matrixx.jsonc"), "utf-8"),
    );
    expect(matrixx.data?.tool_gating?.documents_backend).toBe("auto");
    const opencodeText = readFileSync(join(configDir, "opencode.jsonc"), "utf-8");
    expect(opencodeText).toContain("// preserve me");
    const plugins = readPlugins(join(configDir, "opencode.jsonc"));
    expect(plugins).toContain("existing-plugin");
    expect(plugins.some((entry) => entry === "opencode-matrixx-v2" || entry.startsWith("file://"))).toBe(true);
  });
});

describe("executeSetup idempotency", () => {
  test("re-run leaves the plugin entry unchanged and does not add a second backup", async () => {
    //#given
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, "opencode.jsonc"), '{ "plugin": ["existing-plugin"] }\n');

    //#when
    await executeSetup(baseOpts());
    const second = await executeSetup(baseOpts());

    //#then
    expect(second.ok).toBe(true);
    const backups = readdirSync(configDir).filter((file) => file.startsWith("opencode.jsonc.bak."));
    expect(backups).toHaveLength(1);
    const plugins = readPlugins(join(configDir, "opencode.jsonc"));
    const matrixxEntries = plugins.filter((entry) => entry === "opencode-matrixx-v2" || entry.startsWith("file://"));
    expect(matrixxEntries).toHaveLength(1);
  });
});

describe("executeSetup noInstall", () => {
  test("skips every runner invocation", async () => {
    //#given
    const { ui, captured } = makeUi();
    const { runner, calls } = makeRunner();

    //#when
    const result = await executeSetup({
      ...baseOpts(),
      noInstall: true,
      deps: { ui, runner, statuses: statuses(["ast-grep", "markitdown"]), doctor: passedDoctor },
    });

    //#then
    expect(result.ok).toBe(true);
    expect(result.outcomes).toEqual([]);
    expect(calls).toHaveLength(0);
    expect(captured.notes.map((note) => note.message).join("\n")).toContain("Skipping dependency installs");
  });
});

describe("executeSetup install failure", () => {
  test("a failing dep install is non-fatal and recorded as failed", async () => {
    //#given
    const { ui, captured } = makeUi();
    const { runner } = makeRunner({ code: 1, stdout: "", stderr: "install exploded", timedOut: false });

    //#when
    const result = await executeSetup({
      ...baseOpts(),
      deps: { ui, runner, statuses: statuses(["ast-grep"]), doctor: passedDoctor },
    });

    //#then
    expect(result.ok).toBe(true);
    expect(result.outcomes.some((outcome) => outcome.dep === "ast-grep" && outcome.status === "failed")).toBe(true);
    expect(captured.warn.join("\n")).toContain("ast-grep");
  });
});

describe("executeSetup prewarm", () => {
  test("prewarm:true with markitdown found invokes the runner once", async () => {
    //#given
    const { ui } = makeUi();
    const { runner, calls } = makeRunner();

    //#when
    await executeSetup({
      ...baseOpts(),
      prewarm: true,
      deps: { ui, runner, statuses: statuses(), doctor: passedDoctor },
    });

    //#then
    expect(calls).toHaveLength(1);
    expect(calls[0]!.timeoutMs).toBe(180000);
  });

  test("prewarm is skipped when markitdown is not found", async () => {
    //#given
    const { ui } = makeUi();
    const { runner, calls } = makeRunner();

    //#when
    await executeSetup({
      ...baseOpts(),
      prewarm: true,
      noInstall: true,
      deps: { ui, runner, statuses: statuses(["markitdown"]), doctor: passedDoctor },
    });

    //#then
    expect(calls).toHaveLength(0);
  });
});

describe("executeSetup DCP", () => {
  test("a DCP-enabled state registers @tarquinen/opencode-dcp", async () => {
    //#given
    const { ui } = makeUi();
    const { runner } = makeRunner();

    //#when
    const result = await executeSetup({
      ...baseOpts(),
      deps: { ui, runner, statuses: statuses(), doctor: passedDoctor, prompts: dcpPrompts },
    });

    //#then
    expect(result.ok).toBe(true);
    expect(readPlugins(result.opencodeConfigPath)).toContain(DCP_PLUGIN);
  });
});
