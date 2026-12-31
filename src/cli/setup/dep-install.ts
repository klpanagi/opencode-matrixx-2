import { Buffer } from "node:buffer";
import { existsSync } from "node:fs";
import { getInstallSpecs, type InstallSpec } from "./install-specs";
import type { InstallOutcome, Platform } from "./types";

export type SpawnResult = {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
};

export type SpawnRunner = (argv: string[], opts: { timeoutMs: number }) => Promise<SpawnResult>;

const STREAM_TAIL_BYTES = 4096;
const DETAIL_TAIL_CHARS = 300;
const VERIFY_TIMEOUT_MS = 5000;

async function readTail(stream: ReadableStream<Uint8Array> | undefined, capBytes: number): Promise<string> {
  if (!stream) return "";
  const reader = stream.getReader();
  let tail = Buffer.alloc(0);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      tail = tail.length > 0 ? Buffer.concat([tail, Buffer.from(value)]) : Buffer.from(value);
      if (tail.length > capBytes) tail = tail.subarray(tail.length - capBytes);
    }
  } finally {
    reader.releaseLock();
  }
  return tail.subarray(Math.max(0, tail.length - capBytes)).toString("utf8");
}

export const defaultRunner: SpawnRunner = async (argv, { timeoutMs }) => {
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    const proc = Bun.spawn(argv, { stdout: "pipe", stderr: "pipe" });
    let timedOut = false;
    killTimer = setTimeout(() => {
      timedOut = true;
      proc.kill();
    }, timeoutMs);

    const [stdout, stderr, code] = await Promise.all([
      readTail(proc.stdout as ReadableStream<Uint8Array> | undefined, STREAM_TAIL_BYTES),
      readTail(proc.stderr as ReadableStream<Uint8Array> | undefined, STREAM_TAIL_BYTES),
      proc.exited,
    ]);

    if (timedOut) return { code: -1, stdout, stderr, timedOut: true };
    return { code, stdout, stderr, timedOut: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { code: -1, stdout: "", stderr: message, timedOut: false };
  } finally {
    if (killTimer) clearTimeout(killTimer);
  }
};

function isPlatformCompatible(spec: InstallSpec, platform: Platform): boolean {
  return !spec.platform || spec.platform.includes(platform);
}

function hasVerification(spec: InstallSpec): boolean {
  return Boolean(spec.verifyPath) || (spec.verify?.length ?? 0) > 0;
}

export function selectInstallable(
  missing: { name: string }[],
  platform: Platform,
  specs: InstallSpec[] = getInstallSpecs(),
  isInstalled: (spec: InstallSpec) => boolean = verifyInstall,
): InstallSpec[] {
  const names = new Set(missing.map((dep) => dep.name));
  return specs.filter(
    (spec) =>
      names.has(spec.dep) &&
      !spec.optIn &&
      isPlatformCompatible(spec, platform) &&
      !(hasVerification(spec) && isInstalled(spec)),
  );
}

export function isProjectLocalBinaryPath(path: string): boolean {
  const segments = path.split(/[\\/]+/);
  for (let index = 0; index < segments.length - 1; index += 1) {
    if (segments[index] === "node_modules" && segments[index + 1] === ".bin") return true;
  }
  return false;
}
export function verifyInstall(spec: InstallSpec): boolean {
  if (spec.verifyPath) {
    if (isProjectLocalBinaryPath(spec.verifyPath)) return false;
    return existsSync(spec.verifyPath);
  }
  if (!spec.verify || spec.verify.length === 0) return true;
  const binary = spec.verify[0];
  if (!binary) return false;
  const resolved = Bun.which(binary, { PATH: Bun.env.PATH });
  if (!resolved || isProjectLocalBinaryPath(resolved)) return false;
  try {
    const result = Bun.spawnSync([resolved, ...spec.verify.slice(1)], {
      stdout: "pipe",
      stderr: "pipe",
      timeout: VERIFY_TIMEOUT_MS,
    });
    return result.exitCode === 0;
  } catch {
    return false;
  }
}
function tail(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : text.slice(-maxChars);
}

export async function runDepInstall(
  spec: InstallSpec,
  runner: SpawnRunner,
  opts: { dryRun: boolean; verify?: (spec: InstallSpec) => boolean; hasBinary?: (name: string) => boolean },
): Promise<InstallOutcome> {
  if (opts.dryRun) return { dep: spec.dep, status: "dry-run" };

  const hasBinary = opts.hasBinary ?? ((name: string) => Boolean(Bun.which(name)));
  if (spec.requires && !hasBinary(spec.requires)) {
    return { dep: spec.dep, status: "failed", detail: `missing ${spec.requires}` };
  }

  let result: SpawnResult;
  try {
    result = await runner(spec.argv, { timeoutMs: spec.timeoutMs });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { dep: spec.dep, status: "failed", detail: tail(message, DETAIL_TAIL_CHARS) };
  }

  if (result.timedOut) {
    return { dep: spec.dep, status: "failed", detail: `timed out after ${spec.timeoutMs}ms` };
  }

  if (result.code !== 0) {
    const detail = tail((result.stderr || result.stdout).trim(), DETAIL_TAIL_CHARS);
    return { dep: spec.dep, status: "failed", detail: detail || `exit code ${result.code}` };
  }

  const verify = opts.verify ?? verifyInstall;
  if (!verify(spec)) {
    return {
      dep: spec.dep,
      status: "verification-failed",
      detail: spec.verifyPath ?? spec.verify?.join(" "),
    };
  }

  return { dep: spec.dep, status: "installed" };
}
