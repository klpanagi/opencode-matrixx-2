/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { selectInstallable } from "../../../src/cli/setup/dep-install";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { selectInstallable } from "../../../src/cli/setup/dep-install";
import { getInstallSpecs, type InstallSpec } from "../../../src/cli/setup/install-specs";

const PINNED_VERSIONS = {
  dcp: "@tarquinen/opencode-dcp@3.2.1",
  "ast-grep": "@ast-grep/cli@0.51.3",
  markitdown: "markitdown[all]==0.1.9",
  playwright: "playwright@1.65.1",
} as const;

describe("getInstallSpecs", () => {
  test("contains exactly the four allowlisted install specs", () => {
    //#given the install spec table
    //#when
    const deps = getInstallSpecs().map((spec) => spec.dep);
    //#then only the allowlisted deps are present, in order
    expect(deps).toEqual(["dcp", "ast-grep", "markitdown", "playwright"]);
  });

  test("pins every dependency package to an explicit version", () => {
    //#given every install spec
    const specs = getInstallSpecs();
    //#when collecting each argv element that names a package
    const entries = specs.map((spec) => ({
      dep: spec.dep,
      entry: spec.argv.find((arg) => arg === PINNED_VERSIONS[spec.dep as keyof typeof PINNED_VERSIONS]),
    }));
    //#then the package is always requested at the pinned version
    for (const spec of specs) {
      const pinned = PINNED_VERSIONS[spec.dep as keyof typeof PINNED_VERSIONS];
      expect(spec.argv).toContain(pinned);
    }
    expect(entries.every(({ entry }) => entry !== undefined)).toBe(true);
    expect(specs.find((spec) => spec.dep === "dcp")?.argv).toEqual([
      "npm",
      "install",
      PINNED_VERSIONS.dcp,
      "--prefix",
      getInstallSpecs().find((spec) => spec.dep === "dcp")?.argv[4] as string,
    ]);
    expect(specs.find((spec) => spec.dep === "ast-grep")?.argv).toEqual([
      "bun",
      "add",
      "-g",
      PINNED_VERSIONS["ast-grep"],
    ]);
    expect(specs.find((spec) => spec.dep === "markitdown")?.argv).toEqual([
      "uvx",
      "--from",
      PINNED_VERSIONS.markitdown,
      "markitdown",
      "--version",
    ]);
    expect(specs.find((spec) => spec.dep === "playwright")?.argv).toEqual([
      "npx",
      PINNED_VERSIONS.playwright,
      "install",
    ]);
  });

  test("never carries a bare, unpinned package name", () => {
    //#given every argv element across all specs
    const args = getInstallSpecs().flatMap((spec) => spec.argv);
    //#then no element is the bare package name of a pinned dependency
    for (const pinned of Object.values(PINNED_VERSIONS)) {
      const bare = pinned.replace(/(@|==)[0-9].*$/, "");
      expect(args).not.toContain(bare);
    }
  });

  test("dcp installs into the OpenCode config dir and verifies the package file", () => {
    //#given
    const spec = getInstallSpecs().find((s) => s.dep === "dcp");
    //#when
    const argv = spec?.argv ?? [];
    //#then it is argv-based (no shell) and points at the config prefix
    expect(argv.slice(0, 3)).toEqual(["npm", "install", PINNED_VERSIONS.dcp]);
    expect(argv[3]).toBe("--prefix");
    expect(spec?.requires).toBe("npm");
    expect(spec?.network).toBe(true);
    expect(spec?.timeoutMs).toBe(120000);
    expect(spec?.verify).toBeUndefined();
    expect(spec?.verifyPath).toContain(join("node_modules", "@tarquinen", "opencode-dcp", "package.json"));
  });

  test("markitdown uses uvx with a longer timeout", () => {
    //#given
    const spec = getInstallSpecs().find((s) => s.dep === "markitdown");
    //#when
    //#then the verify argv is the pinned install argv
    expect(spec?.argv.slice(0, 4)).toEqual(["uvx", "--from", PINNED_VERSIONS.markitdown, "markitdown"]);
    expect(spec?.requires).toBe("uvx");
    expect(spec?.timeoutMs).toBe(180000);
    expect(spec?.verify).toEqual(spec?.argv);
  });

  test("playwright is opt-in with the longest timeout", () => {
    //#given
    const spec = getInstallSpecs().find((s) => s.dep === "playwright");
    //#when
    //#then
    expect(spec?.optIn).toBe(true);
    expect(spec?.timeoutMs).toBe(300000);
    expect(spec?.requires).toBe("npx");
  });

  test("ast-grep installs globally through bun", () => {
    //#given
    const spec = getInstallSpecs().find((s) => s.dep === "ast-grep");
    //#when
    //#then
    expect(spec?.argv).toEqual(["bun", "add", "-g", PINNED_VERSIONS["ast-grep"]]);
    expect(spec?.requires).toBe("bun");
    expect(spec?.verify).toEqual(["ast-grep", "--version"]);
  });
});

describe("getInstallSpecs config dir resolution", () => {
  test("re-reads the OpenCode config dir on every call instead of freezing it at import", () => {
    //#given the module was imported before the env var changed
    const prev = process.env.OPENCODE_CONFIG_DIR;
    const dirA = join(tmpdir(), "matrixx-specs-a");
    const dirB = join(tmpdir(), "matrixx-specs-b");
    try {
      //#when resolving the dcp spec against two different config dirs
      process.env.OPENCODE_CONFIG_DIR = dirA;
      const first = getInstallSpecs().find((spec) => spec.dep === "dcp");
      process.env.OPENCODE_CONFIG_DIR = dirB;
      const second = getInstallSpecs().find((spec) => spec.dep === "dcp");
      //#then the prefix and verifyPath follow the current env each time
      expect(first?.argv[4]).toBe(resolve(dirA));
      expect(first?.verifyPath?.startsWith(resolve(dirA))).toBe(true);
      expect(second?.argv[4]).toBe(resolve(dirB));
      expect(second?.verifyPath?.startsWith(resolve(dirB))).toBe(true);
    } finally {
      if (prev === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prev;
    }
  });
});

describe("selectInstallable", () => {
  test("excludes opt-in deps and deps without a spec", () => {
    //#given a mix of opt-in, unknown, and installable missing deps
    const missing = [{ name: "playwright" }, { name: "gitleaks" }, { name: "dcp" }];
    //#and a spec table with no host-dependent verification
    const specs: InstallSpec[] = [
      { dep: "dcp", argv: [], network: true, timeoutMs: 1 },
      { dep: "playwright", argv: [], network: true, timeoutMs: 1, optIn: true },
    ];
    //#when
    const selected = selectInstallable(missing, "linux", specs);
    //#then
    expect(selected.map((spec) => spec.dep)).toEqual(["dcp"]);
  });

  test("filters specs by platform compatibility", () => {
    //#given specs restricted to different platforms
    const specs: InstallSpec[] = [
      { dep: "linux-only", argv: [], network: true, timeoutMs: 1, platform: ["linux"] },
      { dep: "mac-win", argv: [], network: true, timeoutMs: 1, platform: ["darwin", "win32"] },
      { dep: "everywhere", argv: [], network: true, timeoutMs: 1 },
    ];
    //#when
    const onLinux = selectInstallable(
      [{ name: "linux-only" }, { name: "mac-win" }, { name: "everywhere" }],
      "linux",
      specs,
    );
    //#then only platform-compatible specs survive
    expect(onLinux.map((spec) => spec.dep)).toEqual(["linux-only", "everywhere"]);
  });

  test("returns no specs for an empty missing list", () => {
    //#given
    //#when
    const selected = selectInstallable([], "darwin");
    //#then
    expect(selected).toEqual([]);
  });
});
