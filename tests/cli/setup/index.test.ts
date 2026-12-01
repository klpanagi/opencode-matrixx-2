import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DoctorReport } from "../../../src/cli/doctor/types";
import type { SpawnResult } from "../../../src/cli/setup/dep-install";
import { executeSetup } from "../../../src/cli/setup/index";
import type { SetupOptions } from "../../../src/cli/setup/index";
import type { Ui } from "../../../src/cli/setup/ui";

const REQUIRED_NAMES = ["bun", "opencode", "git"];
const OPTIONAL_NAMES = ["headroom", "rtk", "dcp", "gitleaks", "ast-grep", "playwright", "markitdown"];

let sandbox: string;
let configDir: string;
let prevXdg: string | undefined;
let prevOpencodeDir: string | undefined;

beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), "setup-"));
  prevXdg = process.env.XDG_CONFIG_HOME;
  prevOpencodeDir = process.env.OPENCODE_CONFIG_DIR;
  configDir = join(sandbox, ".config", "opencode");
  process.env.XDG_CONFIG_HOME = join(sandbox, ".config");
  process.env.OPENCODE_CONFIG_DIR = configDir;
});

afterEach(() => {
  if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = prevXdg;
  if (prevOpencodeDir === undefined) delete process.env.OPENCODE_CONFIG_DIR;
  else process.env.OPENCODE_CONFIG_DIR = prevOpencodeDir;
  rmSync(sandbox, { recursive: true, force: true });
});

function makeDeps() {
  const notes: string[] = [];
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
    note(message) {
      notes.push(message);
    },
    spinner() {
      return { start() {}, stop() {}, cancel() {}, error() {}, message() {}, clear() {} };
    },
    intro() {},
    outro() {},
    warn() {},
  };
  const status = (name: string, required: boolean) => ({ name, required, found: true, installHint: "" });
  const runner = async (): Promise<SpawnResult> => ({ code: 0, stdout: "", stderr: "", timedOut: false });
  const doctor = async (): Promise<DoctorReport> => ({
    timestamp: new Date().toISOString(),
    checks: [],
    summary: { total: 0, passed: 0, warnings: 0, failed: 0 },
  });
  const deps: NonNullable<SetupOptions["deps"]> = {
    ui,
    runner,
    doctor,
    statuses: () => ({
      required: REQUIRED_NAMES.map((name) => status(name, true)),
      optional: OPTIONAL_NAMES.map((name) => status(name, false)),
    }),
  };
  return { deps, notes };
}

describe("executeSetup --yes --dry-run", () => {
  test("does not write files in dryRun", async () => {
    //#given
    const { deps, notes } = makeDeps();

    //#when
    const result = await executeSetup({ dryRun: true, yes: true, skipPresets: true, deps });

    //#then
    expect(result.ok).toBe(true);
    expect(existsSync(join(configDir, "matrixx.jsonc"))).toBe(false);
    expect(existsSync(join(configDir, "matrixx.json"))).toBe(false);
    expect(notes.join("\n")).toContain("dry run");
  });

  test("creates matrixx config with --yes", async () => {
    //#given
    const { deps } = makeDeps();

    //#when
    const result = await executeSetup({ dryRun: false, yes: true, skipPresets: true, deps });

    //#then
    expect(result.ok).toBe(true);
    const hasFile = existsSync(join(configDir, "matrixx.jsonc")) || existsSync(join(configDir, "matrixx.json"));
    expect(hasFile).toBe(true);
  });

  test("dependency report path via executeSetup contains systems", async () => {
    //#given
    const { deps, notes } = makeDeps();

    //#when
    await executeSetup({ dryRun: true, yes: true, skipPresets: true, deps });

    //#then
    expect(notes.join("\n")).toContain("headroom");
  });
});

describe("setup idempotency", () => {
  test("re-run does not duplicate and creates no backup", async () => {
    //#given
    const { deps } = makeDeps();
    mkdirSync(configDir, { recursive: true });

    //#when
    await executeSetup({ dryRun: false, yes: true, skipPresets: true, deps });
    await executeSetup({ dryRun: false, yes: true, skipPresets: true, deps });

    //#then
    const files = readdirSync(configDir);
    const hasBak = files.some((file) => file.includes("matrixx") && file.includes(".bak."));
    expect(hasBak).toBe(false);
  });
});
