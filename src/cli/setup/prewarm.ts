import type { SpawnRunner } from "./dep-install";
import { getInstallSpecs, type InstallSpec } from "./install-specs";

export const PREWARM_TIMEOUT_MS = 180_000;
export const MARKITDOWN_DEP = "markitdown";

export type PrewarmResult = { ok: boolean; detail: string };

function findMarkitdownSpec(): InstallSpec | undefined {
  return getInstallSpecs().find((spec) => spec.dep === MARKITDOWN_DEP);
}

/**
 * Warm the MarkItDown cache by running the same argv the installer uses.
 * Never throws: every failure mode is folded into `{ ok: false, detail }`.
 */
export async function prewarmMarkitdown(
  runner: SpawnRunner,
  opts: { dryRun: boolean },
): Promise<PrewarmResult> {
  const spec = findMarkitdownSpec();
  if (!spec) return { ok: false, detail: "markitdown install spec not found" };
  if (opts.dryRun) return { ok: true, detail: "would prewarm MarkItDown cache" };

  try {
    const result = await runner(spec.argv, { timeoutMs: PREWARM_TIMEOUT_MS });
    if (result.timedOut) {
      return { ok: false, detail: `timed out after ${PREWARM_TIMEOUT_MS}ms` };
    }
    if (result.code !== 0) {
      const detail = (result.stderr || result.stdout).trim();
      return { ok: false, detail: detail || `exit code ${result.code}` };
    }
    return { ok: true, detail: "cache warmed" };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}
