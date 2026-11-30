import { describe, expect, test } from "bun:test";
import type { SpawnResult } from "../../../src/cli/setup/dep-install";
import { getInstallSpecs } from "../../../src/cli/setup/install-specs";
import { PREWARM_TIMEOUT_MS, prewarmMarkitdown } from "../../../src/cli/setup/prewarm";

type Call = { argv: string[]; timeoutMs: number };

function okResult(): SpawnResult {
  return { code: 0, stdout: "markitdown 0.1.0", stderr: "", timedOut: false };
}

function makeRunner(result: SpawnResult | Error = okResult()) {
  const calls: Call[] = [];
  const runner = async (argv: string[], opts: { timeoutMs: number }): Promise<SpawnResult> => {
    calls.push({ argv, timeoutMs: opts.timeoutMs });
    if (result instanceof Error) throw result;
    return result;
  };
  return { runner, calls };
}

const markitdownSpec = getInstallSpecs().find((spec) => spec.dep === "markitdown");

describe("prewarmMarkitdown", () => {
  test("dry run returns would-prewarm without invoking the runner", async () => {
    //#given
    const { runner, calls } = makeRunner();

    //#when
    const result = await prewarmMarkitdown(runner, { dryRun: true });

    //#then
    expect(result.ok).toBe(true);
    expect(result.detail).toContain("would prewarm");
    expect(calls).toHaveLength(0);
  });

  test("spawns the markitdown argv once with the 180s timeout", async () => {
    //#given
    const { runner, calls } = makeRunner();

    //#when
    const result = await prewarmMarkitdown(runner, { dryRun: false });

    //#then
    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.argv).toEqual(markitdownSpec!.argv);
    expect(calls[0]!.timeoutMs).toBe(PREWARM_TIMEOUT_MS);
    expect(PREWARM_TIMEOUT_MS).toBe(180000);
  });

  test("non-zero exit is reported without throwing", async () => {
    //#given
    const { runner } = makeRunner({ code: 2, stdout: "", stderr: "boom", timedOut: false });

    //#when
    const result = await prewarmMarkitdown(runner, { dryRun: false });

    //#then
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("boom");
  });

  test("timed out run is reported", async () => {
    //#given
    const { runner } = makeRunner({ code: -1, stdout: "", stderr: "", timedOut: true });

    //#when
    const result = await prewarmMarkitdown(runner, { dryRun: false });

    //#then
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("timed out");
  });

  test("runner exception is swallowed into a failed result", async () => {
    //#given
    const { runner } = makeRunner(new Error("spawn exploded"));

    //#when
    const result = await prewarmMarkitdown(runner, { dryRun: false });

    //#then
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("spawn exploded");
  });
});
