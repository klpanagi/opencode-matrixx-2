import { readFileSync } from "node:fs";
import type { MatrixxConfig } from "../../config/schema/matrixx-config";
import { readJsoncFile } from "../../shared/text/jsonc-parser";
import type { DoctorReport } from "../doctor/types";
import type { SpawnRunner } from "./dep-install";
import { getInstallSpecs, type InstallSpec } from "./install-specs";
import type { runSetupPrompts } from "./prompts";
import type { DepStatus, InstallOutcome, Platform, SetupState } from "./types";
import type { Ui } from "./ui";

export type SetupStatuses = { required: DepStatus[]; optional: DepStatus[] };

export type SetupDeps = {
  runner?: SpawnRunner;
  ui?: Ui;
  doctor?: (opts: { category: string }) => Promise<DoctorReport>;
  prompts?: typeof runSetupPrompts;
  statuses?: () => SetupStatuses;
  verify?: (spec: InstallSpec) => boolean;
  isInstalled?: (spec: InstallSpec) => boolean;
  binaries?: (name: string) => boolean;
};

export type SetupOptions = {
  dryRun: boolean;
  yes: boolean;
  skipPresets?: boolean;
  noInstall?: boolean;
  installOptional?: boolean;
  prewarm?: boolean;
  local?: boolean;
  nonInteractive?: boolean;
  /** Test-only injection seam; production callers never pass this. */
  deps?: SetupDeps;
};

export type SetupResult = {
  ok: boolean;
  configPath: string;
  opencodeConfigPath: string;
  outcomes: InstallOutcome[];
  doctorOk: boolean;
};

export function announce(ui: Ui, message: string): void {
  if (ui.intro) ui.intro(message);
  else console.log(message);
}

export function finish(ui: Ui, message: string): void {
  if (ui.outro) ui.outro(message);
  else console.log(message);
}

export function warnUi(ui: Ui, message: string): void {
  if (ui.warn) ui.warn(message);
  else console.warn(message);
}

export function readExistingConfig(path: string): MatrixxConfig | null {
  const parsed = readJsoncFile<MatrixxConfig>(path);
  if (parsed) return parsed;
  try {
    const raw = readFileSync(path, "utf-8");
    return raw.trim() ? (JSON.parse(raw) as MatrixxConfig) : null;
  } catch {
    return null;
  }
}

export function diffTopLevelKeys(existing: MatrixxConfig, next: MatrixxConfig): string[] {
  const before = existing as Record<string, unknown>;
  const after = next as Record<string, unknown>;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changed: string[] = [];
  for (const key of keys) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) changed.push(key);
  }
  return changed.sort();
}

export function platformCompatible(spec: InstallSpec, platform: Platform): boolean {
  return !spec.platform || spec.platform.includes(platform);
}

export function optInSpecs(missing: DepStatus[], platform: Platform): InstallSpec[] {
  const names = new Set(missing.map((dep) => dep.name));
  return getInstallSpecs().filter(
    (spec) => spec.optIn === true && names.has(spec.dep) && platformCompatible(spec, platform),
  );
}

export function dedupeSpecs(specs: InstallSpec[]): InstallSpec[] {
  const seen = new Set<string>();
  const unique: InstallSpec[] = [];
  for (const spec of specs) {
    if (seen.has(spec.dep)) continue;
    seen.add(spec.dep);
    unique.push(spec);
  }
  return unique;
}

export function specForDep(dep: string): InstallSpec | undefined {
  return getInstallSpecs().find((spec) => spec.dep === dep);
}

export function toState(prompted: SetupState & { installs: string[] }): SetupState {
  const { installs: _installs, ...state } = prompted;
  return state;
}

export function isFailed(outcome: InstallOutcome): boolean {
  return outcome.status === "failed" || outcome.status === "verification-failed";
}
