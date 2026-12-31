/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isProjectLocalBinaryPath,
  type SpawnRunner,
  runDepInstall,
  selectInstallable,
  verifyInstall,
} from "../../../src/cli/setup/dep-install";
import type { InstallSpec } from "../../../src/cli/setup/install-specs";

const baseSpec: InstallSpec = {
  dep: "ast-grep",
  argv: ["ast-grep", "--version"],
  network: true,
  timeoutMs: 1000,
};

function fakeRunner(result: Awaited<ReturnType<SpawnRunner>>, calls: string[][] = []): SpawnRunner {
  return async (argv) => {
    calls.push(argv);
    return result;
  };
}

describe("runDepInstall", () => {
  test("dry-run returns dry-run without invoking the runner", async () => {
    //#given a runner spy and dry-run options
    const calls: string[][] = [];
    const runner = fakeRunner({ code: 0, stdout: "", stderr: "", timedOut: false }, calls);
    //#when
    const outcome = await runDepInstall(baseSpec, runner, { dryRun: true });
    //#then the runner is never spawned
    expect(outcome).toEqual({ dep: "ast-grep", status: "dry-run" });
    expect(calls).toHaveLength(0);
  });

  test("timeout maps to a failed outcome mentioning the timeout", async () => {
    //#given a runner that reports a timeout
    const runner = fakeRunner({ code: -1, stdout: "", stderr: "", timedOut: true });
    //#when
    const outcome = await runDepInstall(baseSpec, runner, { dryRun: false });
    //#then
    expect(outcome.status).toBe("failed");
    expect(outcome.detail?.toLowerCase()).toContain("timed out");
  });

  test("nonzero exit maps to failed with the stderr tail", async () => {
    //#given stderr longer than the 300-char tail cap
    const marker = "FINAL-ERROR-MARKER";
    const stderr = `${"x".repeat(500)}${marker}`;
    const runner = fakeRunner({ code: 1, stdout: "", stderr, timedOut: false });
    //#when
    const outcome = await runDepInstall(baseSpec, runner, { dryRun: false });
    //#then the detail keeps the tail and stays under the cap
    expect(outcome.status).toBe("failed");
    expect(outcome.detail?.endsWith(marker)).toBe(true);
    expect(outcome.detail?.length).toBeLessThanOrEqual(300);
  });

  test("missing requires binary fails without spawning the runner", async () => {
    //#given a spec requiring a binary that does not exist
    const spec: InstallSpec = { ...baseSpec, requires: "matrixx-definitely-missing-bin" };
    const calls: string[][] = [];
    const runner = fakeRunner({ code: 0, stdout: "", stderr: "", timedOut: false }, calls);
    //#when
    const outcome = await runDepInstall(spec, runner, { dryRun: false });
    //#then
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toContain("matrixx-definitely-missing-bin");
    expect(calls).toHaveLength(0);
  });

  test("injected hasBinary reporting a missing binary fails without spawning the runner", async () => {
    //#given a spec requiring uvx and an injected binary probe that says it is absent
    const spec: InstallSpec = { ...baseSpec, requires: "uvx" };
    const calls: string[][] = [];
    const runner = fakeRunner({ code: 0, stdout: "", stderr: "", timedOut: false }, calls);
    //#when
    const outcome = await runDepInstall(spec, runner, { dryRun: false, hasBinary: () => false });
    //#then
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toContain("uvx");
    expect(calls).toHaveLength(0);
  });

  test("injected hasBinary reporting a present binary runs the runner", async () => {
    //#given a spec requiring uvx and an injected binary probe that says it is present
    const spec: InstallSpec = { ...baseSpec, requires: "uvx" };
    const calls: string[][] = [];
    const runner = fakeRunner({ code: 0, stdout: "", stderr: "", timedOut: false }, calls);
    //#when
    const outcome = await runDepInstall(spec, runner, { dryRun: false, hasBinary: () => true });
    //#then
    expect(outcome).toEqual({ dep: "ast-grep", status: "installed" });
    expect(calls).toHaveLength(1);
  });

  test("successful spawn with failing verification reports verification-failed", async () => {
    //#given a spec whose verifyPath does not exist
    const spec: InstallSpec = {
      ...baseSpec,
      verifyPath: join(import.meta.dir, "does-not-exist", "package.json"),
    };
    const runner = fakeRunner({ code: 0, stdout: "", stderr: "", timedOut: false });
    //#when
    const outcome = await runDepInstall(spec, runner, { dryRun: false });
    //#then
    expect(outcome.status).toBe("verification-failed");
  });

  test("successful spawn with passing verification reports installed", async () => {
    //#given a spec with no verification commands
    const runner = fakeRunner({ code: 0, stdout: "ok", stderr: "", timedOut: false });
    //#when
    const outcome = await runDepInstall(baseSpec, runner, { dryRun: false });
    //#then
    expect(outcome).toEqual({ dep: "ast-grep", status: "installed" });
  });

  test("a throwing runner never propagates and reports failed", async () => {
    //#given a runner that throws
    const runner: SpawnRunner = async () => {
      throw new Error("spawn exploded");
    };
    //#when
    const outcome = await runDepInstall(baseSpec, runner, { dryRun: false });
    //#then
    expect(outcome.status).toBe("failed");
    expect(outcome.detail).toContain("spawn exploded");
  });
});

describe("verifyInstall", () => {
  test("returns true when there is nothing to verify", () => {
    //#given
    //#when
    //#then
    expect(verifyInstall({ dep: "x", argv: [], network: false, timeoutMs: 1 })).toBe(true);
  });

  test("uses existsSync on verifyPath", () => {
    //#given an existing path and a missing path
    //#when
    const existing = verifyInstall({
      dep: "x",
      argv: [],
      network: false,
      timeoutMs: 1,
      verifyPath: import.meta.path,
    });
    const missing = verifyInstall({
      dep: "x",
      argv: [],
      network: false,
      timeoutMs: 1,
      verifyPath: join(import.meta.dir, "nope", "package.json"),
    });
    //#then
    expect(existing).toBe(true);
    expect(missing).toBe(false);
  });

  test("fails when the verify binary is not on PATH", () => {
    //#given a verify command for a binary that does not exist
    //#when
    const ok = verifyInstall({
      dep: "x",
      argv: [],
      network: false,
      timeoutMs: 1,
      verify: ["matrixx-definitely-missing-bin", "--version"],
    });
    //#then
    expect(ok).toBe(false);
  });
});

describe("verifyInstall ignores project-local binaries", () => {
  test("isProjectLocalBinaryPath detects node_modules/.bin segments", () => {
    //#given absolute and relative project-local binary paths
    //#when classified
    //#then both are project-local while a global bin path is not
    expect(isProjectLocalBinaryPath("/repo/node_modules/.bin/ast-grep")).toBe(true)
    expect(isProjectLocalBinaryPath("node_modules/.bin/ast-grep")).toBe(true)
    expect(isProjectLocalBinaryPath("/usr/local/bin/ast-grep")).toBe(false)
  })
  test("treats a binary only present in node_modules/.bin as not installed", () => {
    //#given a fake project-local bin on PATH
    const root = mkdtempSync(join(tmpdir(), "matrixx-setup-local-"))
    const binDir = join(root, "node_modules", ".bin")
    mkdirSync(binDir, { recursive: true })
    const binary = join(binDir, "matrixx-fake-ast-grep")
    writeFileSync(binary, "#!/bin/sh\nexit 0\n")
    chmodSync(binary, 0o755)
    const originalPath = process.env.PATH
    try {
      process.env.PATH = `${binDir}:${originalPath ?? ""}`
      //#when verified
      const ok = verifyInstall({
        dep: "x",
        argv: [],
        network: false,
        timeoutMs: 1,
        verify: ["matrixx-fake-ast-grep", "--version"],
      })
      //#then it is not accepted as a global install
      expect(ok).toBe(false)
    } finally {
      process.env.PATH = originalPath
      rmSync(root, { recursive: true, force: true })
    }
  })
  test("treats a verifyPath inside node_modules/.bin as not installed", () => {
    //#given an existing project-local bin verifyPath
    const root = mkdtempSync(join(tmpdir(), "matrixx-setup-local-path-"))
    const binDir = join(root, "node_modules", ".bin")
    mkdirSync(binDir, { recursive: true })
    const binary = join(binDir, "matrixx-fake-bin")
    writeFileSync(binary, "#!/bin/sh\nexit 0\n")
    try {
      //#when verified by path
      const ok = verifyInstall({
        dep: "x",
        argv: [],
        network: false,
        timeoutMs: 1,
        verifyPath: binary,
      })
      //#then the project-local path is not accepted
      expect(ok).toBe(false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
  test("accepts a binary found on PATH outside node_modules/.bin", () => {
    //#given a fake global bin directory on PATH
    const root = mkdtempSync(join(tmpdir(), "matrixx-setup-global-"))
    const binDir = join(root, "bin")
    mkdirSync(binDir, { recursive: true })
    const binary = join(binDir, "matrixx-fake-global-grep")
    writeFileSync(binary, "#!/bin/sh\nexit 0\n")
    chmodSync(binary, 0o755)
    const originalPath = process.env.PATH
    try {
      process.env.PATH = `${binDir}:${originalPath ?? ""}`
      //#when verified
      const ok = verifyInstall({
        dep: "x",
        argv: [],
        network: false,
        timeoutMs: 1,
        verify: ["matrixx-fake-global-grep", "--version"],
      })
      //#then it is accepted
      expect(ok).toBe(true)
    } finally {
      process.env.PATH = originalPath
      rmSync(root, { recursive: true, force: true })
    }
  })
})
describe("selectInstallable already-satisfied guard", () => {
  test("skips a spec whose verifyPath already exists, so no spawn happens", () => {
    //#given a spec that verifies an existing package file
    const spec: InstallSpec = {
      dep: "dcp",
      argv: ["npm", "install", "@tarquinen/opencode-dcp@3.2.1"],
      network: true,
      timeoutMs: 1,
      verifyPath: import.meta.path,
    };

    //#when the dependency report still lists it as missing
    const selected = selectInstallable([{ name: "dcp" }], "linux", [spec]);

    //#then it is not selected for installation
    expect(selected).toEqual([]);
  });

  test("keeps a spec that carries no verification information", () => {
    //#given a spec with nothing to verify
    const spec: InstallSpec = { dep: "dcp", argv: [], network: true, timeoutMs: 1 };

    //#when
    const selected = selectInstallable([{ name: "dcp" }], "linux", [spec]);

    //#then the report is still trusted
    expect(selected).toEqual([spec]);
  });
});
