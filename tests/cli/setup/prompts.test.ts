import { describe, expect, test } from "bun:test";
import { runSetupPrompts } from "../../../src/cli/setup/prompts";
import type { Ui } from "../../../src/cli/setup/ui";
import type { DepStatus } from "../../../src/cli/setup/types";
import type { InstallSpec } from "../../../src/cli/setup/install-specs";
import { repoPath } from "../../helpers/repo-root";

type Call = { method: keyof Ui; args: unknown };

function makeUi(overrides: {
  confirm?: (args: { message: string; initialValue?: boolean }) => boolean;
  text?: (args: { message: string; initialValue?: string }) => string;
  select?: (args: { message: string; initialValue?: string }) => string;
  multiselect?: (args: { message: string }) => string[];
} = {}) {
  const calls: Call[] = [];
  const ui: Ui = {
    async confirm(args) {
      calls.push({ method: "confirm", args });
      return overrides.confirm ? overrides.confirm(args) : false;
    },
    async text(args) {
      calls.push({ method: "text", args });
      return overrides.text ? overrides.text(args) : (args.initialValue ?? "");
    },
    async select(args) {
      calls.push({ method: "select", args });
      return overrides.select ? overrides.select(args) : (args.initialValue ?? "");
    },
    async multiselect(args) {
      calls.push({ method: "multiselect", args });
      return overrides.multiselect ? overrides.multiselect(args) : [];
    },
    note(message, title) {
      calls.push({ method: "note", args: { message, title } });
    },
    spinner() {
      return { start() {}, stop() {}, cancel() {}, error() {}, message() {}, clear() {} };
    },
  };
  return { ui, calls };
}

function methodCalls(calls: Call[], method: keyof Ui): Call[] {
  return calls.filter((call) => call.method === method);
}

function markitdown(found: boolean): DepStatus {
  return { name: "markitdown", required: false, found, installHint: "uvx --from markitdown[all] markitdown" };
}

function missingDep(name: string, installHint: string): DepStatus {
  return { name, required: false, found: false, installHint };
}

const astGrepSpec: InstallSpec = {
  dep: "ast-grep",
  argv: ["bun", "add", "-g", "@ast-grep/cli"],
  requires: "bun",
  network: true,
  timeoutMs: 120000,
};

describe("runSetupPrompts --yes", () => {
  test("returns defaults without touching the ui", async () => {
    const { ui, calls } = makeUi();
    const state = await runSetupPrompts([], { yes: true, ui });
    expect(state.taskSystem).toBe(true);
    expect(state.headroom.enabled).toBe(false);
    expect(state.rtk.enabled).toBe(false);
    expect(state.dcp.enabled).toBe(false);
    expect(state.contextMode).toBe(false);
    expect(state.documentsBackend).toBe("auto");
    expect(state.installs).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  test("headroom decline defaults to disabled", async () => {
    const state = await runSetupPrompts([], { yes: true });
    expect(state.headroom.enabled).toBe(false);
    expect(state.headroom.proxyUrl).toBeUndefined();
  });
});

describe("runSetupPrompts documents_backend", () => {
  test("uvx absent: notes builtin fallback, no select, resolves auto", async () => {
    const { ui, calls } = makeUi();
    const state = await runSetupPrompts([], { ui });
    expect(state.documentsBackend).toBe("auto");
    const notes = methodCalls(calls, "note");
    expect(notes).toHaveLength(1);
    expect(String((notes[0]!.args as { message: string }).message)).toContain("builtin backend");
    expect(methodCalls(calls, "select")).toHaveLength(0);
  });

  test("uvx present: select offers 3 options and honors the chosen value", async () => {
    const { ui, calls } = makeUi({ select: () => "builtin" });
    const state = await runSetupPrompts([markitdown(true)], { ui });
    expect(state.documentsBackend).toBe("builtin");
    const selects = methodCalls(calls, "select");
    expect(selects).toHaveLength(1);
    const options = (selects[0]!.args as { options: { value: string }[] }).options;
    expect(options.map((option) => option.value)).toEqual(["auto", "markitdown", "builtin"]);
  });
});

describe("runSetupPrompts installs", () => {
  test("installable deps are selected via multiselect and confirm returns dep names", async () => {
    const { ui, calls } = makeUi({
      multiselect: () => ["ast-grep"],
      confirm: (args) => args.message === "Run selected installs now?",
    });
    const state = await runSetupPrompts([markitdown(true), missingDep("ast-grep", "bun add -g @ast-grep/cli")], {
      ui,
      installable: [astGrepSpec],
    });
    expect(state.installs).toEqual(["ast-grep"]);
    const multi = methodCalls(calls, "multiselect");
    expect(multi).toHaveLength(1);
    const optionValues = (multi[0]!.args as { options: { value: string }[] }).options.map((option) => option.value);
    expect(optionValues).toEqual(["ast-grep"]);
    const confirmMessages = methodCalls(calls, "confirm").map(
      (call) => (call.args as { message: string }).message,
    );
    expect(confirmMessages).toContain("Run selected installs now?");
  });

  test("non-installable missing dep only produces a manual note, no Install confirm", async () => {
    const { ui, calls } = makeUi();
    const state = await runSetupPrompts([missingDep("foo", "install foo manually")], { ui });
    expect(state.installs).toEqual([]);
    const notes = methodCalls(calls, "note").map((call) => (call.args as { message: string }).message);
    expect(notes).toContain("install foo manually");
    const confirmMessages = methodCalls(calls, "confirm").map(
      (call) => (call.args as { message: string }).message,
    );
    expect(confirmMessages.some((message) => message.startsWith("Install "))).toBe(false);
    expect(methodCalls(calls, "multiselect")).toHaveLength(0);
  });
});

describe("prompts content", () => {
  test("prompts.ts contains required system prompts", async () => {
    const content = await Bun.file(repoPath("src/cli/setup/prompts.ts")).text();
    expect(content).toContain("tasks.enabled");
    expect(content).toContain("Headroom");
    expect(content).toContain("RTK");
    expect(content).toContain("DCP");
    expect(content).toContain("context-mode");
  });
});
