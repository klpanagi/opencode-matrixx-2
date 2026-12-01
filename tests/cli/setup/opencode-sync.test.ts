/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SetupState } from "../../../src/cli/setup/types";
import { parseJsoncSafe } from "../../../src/shared/text/jsonc-parser";
import {
  hasContextModePlugin,
  normalizePlugins,
  resolveOpencodeConfigPath,
  syncOpencodePlugins,
} from "../../../src/cli/setup/opencode-sync";

const DCP_PLUGIN = "@tarquinen/opencode-dcp";
const CONTEXT_VARIANTS = ["context-mode", "@tarquinen/context-mode", "opencode-context-mode"];

function baseState(overrides: Partial<SetupState> = {}): SetupState {
  return {
    taskSystem: true,
    headroom: { enabled: false },
    rtk: { enabled: false },
    dcp: { enabled: false },
    contextMode: false,
    documentsBackend: "auto",
    ...overrides,
  };
}

function makeCheckout(dir: string): void {
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "dist"), { recursive: true });
  writeFileSync(join(dir, "src", "index.ts"), "export default {}\n");
  writeFileSync(join(dir, "package.json"), '{ "name": "fixture" }\n');
  writeFileSync(join(dir, "dist", "index.js"), "export default {}\n");
}

function readPlugins(cfgPath: string): string[] {
  const parsed = parseJsoncSafe<{ plugin?: string[] }>(readFileSync(cfgPath, "utf-8"));
  return parsed.data?.plugin ?? [];
}

let sandbox: string | null = null;
let prevXdg: string | undefined;

function useSandbox(): string {
  sandbox = mkdtempSync(join(tmpdir(), "opencode-sync-"));
  prevXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = sandbox;
  return sandbox;
}

afterEach(() => {
  if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = prevXdg;
  prevXdg = undefined;
  if (sandbox) rmSync(sandbox, { recursive: true, force: true });
  sandbox = null;
});

describe("hasContextModePlugin", () => {
  test("detects variants", () => {
    expect(hasContextModePlugin(["context-mode"])).toBe(true);
    expect(hasContextModePlugin(["@tarquinen/context-mode"])).toBe(true);
    expect(hasContextModePlugin(["opencode-context-mode"])).toBe(true);
    expect(hasContextModePlugin(["other"])).toBe(false);
  });
});

describe("normalizePlugins", () => {
  test("ensures context-mode and removes legacy variants when enabled", () => {
    //#given
    const state = baseState({ contextMode: true });

    //#when
    const result = normalizePlugins(state);

    //#then
    expect(result.ensure).toContain("context-mode");
    expect(result.remove).toEqual(["@tarquinen/context-mode", "opencode-context-mode"]);
  });

  test("ensures the DCP plugin when dcp is enabled", () => {
    //#given
    const state = baseState({ contextMode: true, dcp: { enabled: true } });

    //#when
    const result = normalizePlugins(state);

    //#then
    expect(result.ensure).toContain(DCP_PLUGIN);
  });

  test("does not remove DCP when dcp is disabled", () => {
    //#given
    const state = baseState({ contextMode: true, dcp: { enabled: false } });

    //#when
    const result = normalizePlugins(state);

    //#then
    expect(result.remove).not.toContain(DCP_PLUGIN);
  });

  test("removes every context-mode variant when disabled", () => {
    //#given
    const state = baseState({ contextMode: false });

    //#when
    const result = normalizePlugins(state);

    //#then
    expect(result.remove).toEqual(CONTEXT_VARIANTS);
    expect(result.ensure).toEqual([]);
  });
});

describe("syncOpencodePlugins", () => {
  test("dryRun does not write", async () => {
    const dir = useSandbox();
    await syncOpencodePlugins(baseState({ contextMode: true }), { dryRun: true });
    const cfgDir = join(dir, "opencode");
    expect(existsSync(join(cfgDir, "opencode.jsonc"))).toBe(false);
    expect(existsSync(join(cfgDir, "opencode.json"))).toBe(false);
  });

  test("preserves a seeded // keep-me comment and adds the entry", async () => {
    //#given
    const dir = useSandbox();
    const cfgDir = join(dir, "opencode");
    mkdirSync(cfgDir, { recursive: true });
    const cfgPath = join(cfgDir, "opencode.jsonc");
    writeFileSync(cfgPath, '{\n  // keep-me\n  "plugin": ["some-other-plugin"]\n}\n');
    const project = join(dir, "project");
    makeCheckout(project);

    //#when
    const result = await syncOpencodePlugins(baseState({ contextMode: true }), {
      dryRun: false,
      cwd: project,
      local: true,
    });

    //#then
    expect(result.path).toBe(cfgPath);
    expect(result.changed).toBe(true);
    const text = readFileSync(cfgPath, "utf-8");
    expect(text).toContain("// keep-me");
    expect(readPlugins(cfgPath)).toContain(`file://${join(project, "dist", "index.js")}`);
  });

  test("adds @tarquinen/opencode-dcp when dcp is enabled", async () => {
    //#given
    const dir = useSandbox();
    mkdirSync(join(dir, "opencode"), { recursive: true });
    const cfgPath = join(dir, "opencode", "opencode.jsonc");
    writeFileSync(cfgPath, '{ "plugin": [] }\n');

    //#when
    await syncOpencodePlugins(baseState({ contextMode: true, dcp: { enabled: true } }), {
      dryRun: false,
    });

    //#then
    expect(readPlugins(cfgPath)).toContain(DCP_PLUGIN);
  });

  test("second identical call reports changed:false and adds no backup", async () => {
    //#given
    const dir = useSandbox();
    const cfgDir = join(dir, "opencode");
    mkdirSync(cfgDir, { recursive: true });
    writeFileSync(join(cfgDir, "opencode.jsonc"), '{ "plugin": ["some-other-plugin"] }\n');
    const state = baseState({ contextMode: true });
    await syncOpencodePlugins(state, { dryRun: false });
    const backupsFirst = readdirSync(cfgDir).filter((f) => f.includes(".bak.")).length;

    //#when
    const second = await syncOpencodePlugins(state, { dryRun: false });

    //#then
    expect(second.changed).toBe(false);
    expect(readdirSync(cfgDir).filter((f) => f.includes(".bak.")).length).toBe(backupsFirst);
  });

  test("preserves an unrelated user plugin", async () => {
    //#given
    const dir = useSandbox();
    mkdirSync(join(dir, "opencode"), { recursive: true });
    const cfgPath = join(dir, "opencode", "opencode.jsonc");
    writeFileSync(cfgPath, '{ "plugin": ["some-other-plugin"] }\n');

    //#when
    await syncOpencodePlugins(baseState({ contextMode: true }), { dryRun: false });

    //#then
    expect(readPlugins(cfgPath)).toContain("some-other-plugin");
  });

  test("removes context-mode variants when disabled", async () => {
    //#given
    const dir = useSandbox();
    mkdirSync(join(dir, "opencode"), { recursive: true });
    const cfgPath = join(dir, "opencode", "opencode.jsonc");
    writeFileSync(
      cfgPath,
      '{ "plugin": ["context-mode", "@tarquinen/context-mode", "opencode-context-mode"] }\n',
    );

    //#when
    await syncOpencodePlugins(baseState({ contextMode: false }), { dryRun: false });

    //#then
    const plugins = readPlugins(cfgPath);
    for (const variant of CONTEXT_VARIANTS) {
      expect(plugins).not.toContain(variant);
    }
  });

  test("dedupes context-mode variants", async () => {
    const dir = useSandbox();
    const cfgDir = join(dir, "opencode");
    mkdirSync(cfgDir, { recursive: true });
    writeFileSync(
      join(cfgDir, "opencode.jsonc"),
      JSON.stringify({ plugin: ["opencode-matrixx-v2", "@tarquinen/context-mode", "context-mode"] }),
    );
    const state = baseState({ contextMode: true });
    await syncOpencodePlugins(state, { dryRun: false });
    const txt = readFileSync(join(cfgDir, "opencode.jsonc"), "utf-8");
    const parsed = JSON.parse(txt);
    expect(parsed.plugin.filter((p: string) => p === "context-mode").length).toBe(1);
    expect(parsed.plugin.includes("@tarquinen/context-mode")).toBe(false);
    await syncOpencodePlugins(state, { dryRun: false });
    const parsed2 = JSON.parse(readFileSync(join(cfgDir, "opencode.jsonc"), "utf-8"));
    expect(parsed2.plugin.filter((p: string) => p === "context-mode").length).toBe(1);
  });
});

describe("resolveOpencodeConfigPath", () => {
  test("resolves a path inside the opencode config directory", () => {
    //#given
    const dir = useSandbox();

    //#when
    const result = resolveOpencodeConfigPath();

    //#then
    expect(["json", "jsonc", "none"]).toContain(result.format);
    expect(result.path.startsWith(join(dir, "opencode"))).toBe(true);
  });
});
