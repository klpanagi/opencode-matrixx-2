import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildMatrixxConfig, previewDiff, resolveMatrixxConfigPath, writeMatrixxConfig } from "../../../src/cli/setup/config-writer";
import { MatrixxConfigSchema } from "../../../src/config/schema/matrixx-config";
import type { SetupState } from "../../../src/cli/setup/types";

function makeState(overrides: Partial<SetupState> = {}): SetupState {
  return {
    taskSystem: true,
    headroom: { enabled: false },
    rtk: { enabled: false },
    dcp: { enabled: false },
    contextMode: false,
    documentsBackend: "builtin",
    ...overrides,
  };
}

describe("buildMatrixxConfig", () => {
  test("creates config from state", () => {
    const c = buildMatrixxConfig(makeState({ headroom: { enabled: true, proxyUrl: "http://127.0.0.1:8787" }, dcp: { enabled: true } }), null);
    expect(c.tasks?.enabled).toBe(true);
    expect((c.headroom as unknown as { enabled: boolean }).enabled).toBe(true);
    expect((c.dcp as unknown as { enabled: boolean }).enabled).toBe(true);
  });

  test("preserves existing fields", () => {
    const existing = { disabled_hooks: ["comment-checker"] } as unknown as import("../../../src/config/schema/matrixx-config").MatrixxConfig;
    const c = buildMatrixxConfig(makeState(), existing);
    expect((c as unknown as { disabled_hooks: string[] }).disabled_hooks).toContain("comment-checker");
  });
  test("writes tool_gating.documents_backend from state", () => {
    //#given a setup state selecting the builtin documents backend
    const state = makeState({ documentsBackend: "builtin" });
    //#when building the config with no existing file
    const c = buildMatrixxConfig(state, null);
    //#then the tool_gating section records the backend
    expect(c.tool_gating?.documents_backend).toBe("builtin");
  });

  test("preserves sibling tool_gating flags when writing documents_backend", () => {
    //#given an existing config with sibling tool_gating flags
    const existing = {
      tool_gating: { documents: true, pdf_figures: false },
    } as unknown as import("../../../src/config/schema/matrixx-config").MatrixxConfig;
    //#when building with a markitdown backend
    const c = buildMatrixxConfig(makeState({ documentsBackend: "markitdown" }), existing);
    //#then the new key and every sibling survive
    expect(c.tool_gating?.documents_backend).toBe("markitdown");
    expect(c.tool_gating?.documents).toBe(true);
    expect(c.tool_gating?.pdf_figures).toBe(false);
  });

  test("built config passes schema validation and keeps documents_backend", () => {
    //#given a state selecting the builtin backend
    const state = makeState({ documentsBackend: "builtin" });
    //#when building and validating the config
    const c = buildMatrixxConfig(state, null);
    const parsed = MatrixxConfigSchema.safeParse(c);
    //#then validation succeeds and the key is retained
    expect(parsed.success).toBe(true);
    expect(parsed.success ? parsed.data.tool_gating?.documents_backend : undefined).toBe("builtin");
  });

  test("leaves other top-level sections unchanged and omits the key for legacy state", () => {
    //#given an existing config with sibling sections
    const existing = {
      tasks: { enabled: false, storage_path: "custom/tasks" },
      headroom: { enabled: true, project: "proj" },
      rtk: { enabled: true, binary_path: "/bin/rtk" },
      dcp: { enabled: true, profiles: {} },
    } as unknown as import("../../../src/config/schema/matrixx-config").MatrixxConfig;
    //#when building with a documents backend
    const withBackend = buildMatrixxConfig(makeState({ documentsBackend: "auto" }), existing);
    //#and building the same state with a legacy (undefined) backend
    const legacyState = { ...makeState(), documentsBackend: undefined } as unknown as SetupState;
    const withoutBackend = buildMatrixxConfig(legacyState, existing);
    //#then no other top-level section changes
    expect(withBackend.tasks).toEqual(withoutBackend.tasks);
    expect(withBackend.headroom).toEqual(withoutBackend.headroom);
    expect(withBackend.rtk).toEqual(withoutBackend.rtk);
    expect(withBackend.dcp).toEqual(withoutBackend.dcp);
    //#and the key is never written for the legacy state
    expect(withoutBackend.tool_gating?.documents_backend).toBeUndefined();
});

});
describe("previewDiff", () => {
  test("produces diff lines", () => {
    const d = previewDiff("a\nb", "a\nc");
    expect(d).toContain("- b");
    expect(d).toContain("+ c");
  });
});

describe("resolveMatrixxConfigPath", () => {
  test("returns format and path", () => {
    const r = resolveMatrixxConfigPath();
    expect(["json", "jsonc", "none"]).toContain(r.format);
    expect(r.path).toContain("matrixx");
  });
});

describe("writeMatrixxConfig", () => {
  test("new file creates and validates", async () => {
    const dir = mkdtempSync(join(tmpdir(), "matrixx-test-"));
    const p = join(dir, "matrixx.jsonc");
    const c = buildMatrixxConfig(makeState(), null);
    await writeMatrixxConfig(p, c, { dryRun: false, backup: false });
    expect(existsSync(p)).toBe(true);
    const txt = readFileSync(p, "utf-8");
    expect(JSON.parse(txt)).toHaveProperty("tasks");
    rmSync(dir, { recursive: true, force: true });
  });

  test("merge preserves custom and creates backup", async () => {
    const dir = mkdtempSync(join(tmpdir(), "matrixx-test-"));
    const p = join(dir, "matrixx.jsonc");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(p, JSON.stringify({ disabled_hooks: ["comment-checker"], headroom: { enabled: false } }));
    const c = buildMatrixxConfig(makeState({ headroom: { enabled: true, proxyUrl: "http://127.0.0.1:8787" } }), null);
    await writeMatrixxConfig(p, c, { dryRun: false, backup: true });
    const txt = readFileSync(p, "utf-8");
    const parsed = JSON.parse(txt);
    expect(parsed.disabled_hooks).toContain("comment-checker");
    expect(parsed.headroom.enabled).toBe(true);
    const hasBak = existsSync(dir) && (await import("node:fs")).readdirSync(dir).some((f: string) => f.startsWith("matrixx.jsonc.bak."));
    expect(hasBak).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });

  test("dryRun writes nothing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "matrixx-test-"));
    const p = join(dir, "matrixx.jsonc");
    const c = buildMatrixxConfig(makeState(), null);
    await writeMatrixxConfig(p, c, { dryRun: true, backup: false });
    expect(existsSync(p)).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe("writeMatrixxConfig idempotency", () => {
  test("a second identical write creates no backup and rewrites nothing", async () => {
    //#given a config file already written with backups enabled
    const dir = mkdtempSync(join(tmpdir(), "matrixx-test-"));
    const p = join(dir, "matrixx.jsonc");
    const c = buildMatrixxConfig(makeState(), null);
    await writeMatrixxConfig(p, c, { dryRun: false, backup: true });
    const first = readFileSync(p, "utf-8");
    utimesSync(p, 0, 0);

    //#when writing the same config again
    await writeMatrixxConfig(p, c, { dryRun: false, backup: true });

    //#then no backup is made, the bytes are stable, and the file is not rewritten
    expect(readdirSync(dir).filter((f) => f.includes(".bak."))).toHaveLength(0);
    expect(readFileSync(p, "utf-8")).toBe(first);
    expect(statSync(p).mtimeMs).toBe(0);
    rmSync(dir, { recursive: true, force: true });
  });

  test("a changed config creates exactly one backup", async () => {
    //#given a config written with headroom disabled
    const dir = mkdtempSync(join(tmpdir(), "matrixx-test-"));
    const p = join(dir, "matrixx.jsonc");
    await writeMatrixxConfig(p, buildMatrixxConfig(makeState({ headroom: { enabled: false } }), null), { dryRun: false, backup: true });

    //#when writing a config with headroom enabled
    await writeMatrixxConfig(p, buildMatrixxConfig(makeState({ headroom: { enabled: true } }), null), { dryRun: false, backup: true });

    //#then exactly one backup is created
    expect(readdirSync(dir).filter((f) => f.startsWith("matrixx.jsonc.bak."))).toHaveLength(1);
    rmSync(dir, { recursive: true, force: true });
  });
});


describe("backup file permissions", () => {
  const mode = (path: string): number => statSync(path).mode & 0o777;
  const backupNamed = (dir: string, prefix: string): string => {
    const name = readdirSync(dir).find((file) => file.startsWith(`${prefix}.bak.`));
    if (name === undefined) throw new Error(`no backup for ${prefix}`);
    return join(dir, name);
  };

  test("matrixx config backup is readable only by the owner", async () => {
    //#given an existing config file with default permissions
    const { writeFileSync } = await import("node:fs");
    const dir = mkdtempSync(join(tmpdir(), "matrixx-test-"));
    const p = join(dir, "matrixx.jsonc");
    writeFileSync(p, JSON.stringify({ headroom: { enabled: false } }));
    try {
      //#when writing a changed config with backups enabled
      await writeMatrixxConfig(p, buildMatrixxConfig(makeState({ headroom: { enabled: true } }), null), { dryRun: false, backup: true });
      //#then the backup is mode 0600
      expect(mode(backupNamed(dir, "matrixx.jsonc"))).toBe(0o600);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("presets and agents backups are readable only by the owner", async () => {
    //#given existing presets and agents files with default permissions
    const { writeFileSync } = await import("node:fs");
    const { writeAgentsFile, writePresetsFile } = await import("../../../src/cli/setup/config-writer");
    const dir = mkdtempSync(join(tmpdir(), "matrixx-test-"));
    const configPath = join(dir, "matrixx.jsonc");
    writeFileSync(join(dir, "matrixx.presets.jsonc"), '{ "old": {} }\n');
    writeFileSync(join(dir, "matrixx.agents.jsonc"), '{ "agents": {} }\n');
    try {
      //#when writing different presets and agents with backups enabled
      writePresetsFile(configPath, { demo: {} } as never, { dryRun: false, backup: true });
      writeAgentsFile(configPath, { agents: { demo: {} } }, { dryRun: false, backup: true });
      //#then both backups are mode 0600
      expect(mode(backupNamed(dir, "matrixx.presets.jsonc"))).toBe(0o600);
      expect(mode(backupNamed(dir, "matrixx.agents.jsonc"))).toBe(0o600);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("inherits a more restrictive source mode instead of widening it", async () => {
    //#given a source file already restricted to the owner
    const { chmodSync, writeFileSync } = await import("node:fs");
    const { backupMode } = await import("../../../src/shared/io/secure-write");
    const dir = mkdtempSync(join(tmpdir(), "matrixx-test-"));
    const p = join(dir, "matrixx.jsonc");
    writeFileSync(p, "{}\n");
    try {
      //#when the source is later tightened to owner-read only
      chmodSync(p, 0o400);
      //#then the backup mode keeps it instead of widening back to 0600
      expect(backupMode(p)).toBe(0o400);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("writeMatrixxConfig dry run and unknown keys", () => {
  test("dry run never creates the config directory", async () => {
    //#given a target inside a directory that does not exist
    const root = mkdtempSync(join(tmpdir(), "matrixx-test-"));
    const target = join(root, "nested", "opencode", "matrixx.jsonc");
    try {
      //#when writing with dryRun
      await writeMatrixxConfig(target, buildMatrixxConfig(makeState(), null), { dryRun: true, backup: true });
      //#then nothing was created
      expect(existsSync(join(root, "nested"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("keeps unknown top-level keys while updating wizard-owned sections", async () => {
    //#given a hand-edited config with a key the wizard does not own
    const { writeFileSync } = await import("node:fs");
    const dir = mkdtempSync(join(tmpdir(), "matrixx-test-"));
    const p = join(dir, "matrixx.jsonc");
    writeFileSync(p, JSON.stringify({ custom_flag: { nested: true }, headroom: { enabled: false } }));
    try {
      //#when the wizard rewrites its own section
      await writeMatrixxConfig(p, buildMatrixxConfig(makeState({ headroom: { enabled: true } }), null), {
        dryRun: false,
        backup: true,
      });
      //#then the unknown key survives and the wizard key is updated
      const parsed = JSON.parse(readFileSync(p, "utf-8")) as Record<string, unknown>;
      expect(parsed.custom_flag).toEqual({ nested: true });
      expect((parsed.headroom as { enabled: boolean }).enabled).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
