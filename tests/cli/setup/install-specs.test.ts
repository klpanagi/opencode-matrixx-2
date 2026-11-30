/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { selectInstallable } from "../../../src/cli/setup/dep-install";
import { INSTALL_SPECS, type InstallSpec } from "../../../src/cli/setup/install-specs";

describe("INSTALL_SPECS", () => {
  test("contains exactly the four allowlisted install specs", () => {
    //#given the module-level install spec table
    //#when
    const deps = INSTALL_SPECS.map((spec) => spec.dep);
    //#then only the allowlisted deps are present, in order
    expect(deps).toEqual(["dcp", "ast-grep", "markitdown", "playwright"]);
  });

  test("dcp installs into the OpenCode config dir and verifies the package file", () => {
    //#given
    const spec = INSTALL_SPECS.find((s) => s.dep === "dcp");
    //#when
    const argv = spec?.argv ?? [];
    //#then it is argv-based (no shell) and points at the config prefix
    expect(argv.slice(0, 3)).toEqual(["npm", "install", "@tarquinen/opencode-dcp"]);
    expect(argv[3]).toBe("--prefix");
    expect(spec?.requires).toBe("npm");
    expect(spec?.network).toBe(true);
    expect(spec?.timeoutMs).toBe(120000);
    expect(spec?.verify).toBeUndefined();
    expect(spec?.verifyPath).toContain(join("node_modules", "@tarquinen", "opencode-dcp", "package.json"));
  });

  test("markitdown uses uvx with a longer timeout", () => {
    //#given
    const spec = INSTALL_SPECS.find((s) => s.dep === "markitdown");
    //#when
    //#then
    expect(spec?.argv.slice(0, 4)).toEqual(["uvx", "--from", "markitdown[all]", "markitdown"]);
    expect(spec?.requires).toBe("uvx");
    expect(spec?.timeoutMs).toBe(180000);
    expect(spec?.verify).toEqual(spec?.argv);
  });

  test("playwright is opt-in with the longest timeout", () => {
    //#given
    const spec = INSTALL_SPECS.find((s) => s.dep === "playwright");
    //#when
    //#then
    expect(spec?.optIn).toBe(true);
    expect(spec?.timeoutMs).toBe(300000);
    expect(spec?.requires).toBe("npx");
  });

  test("ast-grep installs globally through bun", () => {
    //#given
    const spec = INSTALL_SPECS.find((s) => s.dep === "ast-grep");
    //#when
    //#then
    expect(spec?.argv).toEqual(["bun", "add", "-g", "@ast-grep/cli"]);
    expect(spec?.requires).toBe("bun");
    expect(spec?.verify).toEqual(["ast-grep", "--version"]);
  });
});

describe("selectInstallable", () => {
  test("excludes opt-in deps and deps without a spec", () => {
    //#given a mix of opt-in, unknown, and installable missing deps
    const missing = [{ name: "playwright" }, { name: "gitleaks" }, { name: "dcp" }];
    //#when
    const selected = selectInstallable(missing, "linux");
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
