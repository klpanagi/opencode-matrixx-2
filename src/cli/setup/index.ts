export { PLATFORM_INSTALL_COMMANDS } from "./constants";
export { checkOptionalDeps, checkRequiredDeps, formatDepReport, getInstallCommand, getPlatform, isBunVersionOk, isOpenCodeVersionOk } from "./deps";
export type { PrewarmResult } from "./prewarm";
export { prewarmMarkitdown } from "./prewarm";
export { runSetupPrompts } from "./prompts";
export type { SetupDeps, SetupOptions, SetupResult, SetupStatuses } from "./steps";
export type { DepStatus, InstallOutcome, Platform, SetupState } from "./types";

import { formatDoctorReport } from "../doctor/format";
import { runDoctor } from "../doctor/index";
import { buildMatrixxConfig, resolveMatrixxConfigPath, writeMatrixxConfig } from "./config-writer";
import { defaultRunner, runDepInstall, type SpawnRunner, selectInstallable } from "./dep-install";
import { checkOptionalDeps, checkRequiredDeps, formatDepReport, getPlatform } from "./deps";
import type { InstallSpec } from "./install-specs";
import { resolveOpencodeConfigPath, syncOpencodePlugins } from "./opencode-sync";
import { runPresetWizard } from "./preset-wizard";
import { prewarmMarkitdown } from "./prewarm";
import { runSetupPrompts } from "./prompts";
import {
  announce,
  dedupeSpecs,
  diffTopLevelKeys,
  finish,
  isFailed,
  optInSpecs,
  platformCompatible,
  readExistingConfig,
  type SetupOptions,
  type SetupResult,
  specForDep,
  toState,
  warnUi,
} from "./steps";
import type { InstallOutcome, SetupState } from "./types";
import { defaultUi, isInteractive, type Ui } from "./ui";

const MARKITDOWN_DEP = "markitdown";

/** Printed when a run cannot prompt and was not given explicit consent via --yes. */
export const NO_TTY_SKIP_NOTICE =
  "No TTY detected: skipped dependency installation and prewarm. Re-run with --yes to install automatically, or install manually (see docs/install.md).";

const SYNC_WRITE_ERRORS = new Set(["EACCES", "EPERM", "EROFS", "ENOSPC"]);

/** Human message for expected plugin-sync failures; null means the error is unexpected. */
function describeSyncFailure(err: unknown): string | null {
  if (err instanceof SyntaxError) return `invalid JSONC: ${err.message}`;
  const code = (err as { code?: unknown } | null)?.code;
  if (typeof code === "string" && SYNC_WRITE_ERRORS.has(code)) {
    return `${code}: ${err instanceof Error ? err.message : String(err)}`;
  }
  return null;
}

async function runSpecs(
  specs: InstallSpec[],
  runner: SpawnRunner,
  opts: SetupOptions,
  outcomes: InstallOutcome[],
  ui: Ui,
): Promise<void> {
  for (const spec of specs) {
    const outcome = await runDepInstall(spec, runner, {
      dryRun: opts.dryRun,
      verify: opts.deps?.verify,
      hasBinary: opts.deps?.binaries,
    });
    outcomes.push(outcome);
    if (isFailed(outcome)) {
      warnUi(ui, `Failed to install ${spec.dep}: ${outcome.detail ?? outcome.status}`);
    }
  }
}

export async function executeSetup(opts: SetupOptions): Promise<SetupResult> {
  const ui = opts.deps?.ui ?? defaultUi;
  const runner = opts.deps?.runner ?? defaultRunner;
  const prompts = opts.deps?.prompts ?? runSetupPrompts;
  const doctor = opts.deps?.doctor ?? runDoctor;
  const statuses = opts.deps?.statuses ?? (() => ({ required: checkRequiredDeps(), optional: checkOptionalDeps() }));

  const matrixxPath = resolveMatrixxConfigPath().path;
  const opencodePath = resolveOpencodeConfigPath().path;
  const earlyResult = (ok: boolean, outcomes: InstallOutcome[] = []): SetupResult => ({
    ok,
    configPath: matrixxPath,
    opencodeConfigPath: opencodePath,
    outcomes,
    doctorOk: false,
  });

  announce(ui, "Matrixx setup");

  const { required, optional } = statuses();
  const missingRequired = required.filter((dep) => !dep.found);
  if (missingRequired.length > 0) {
    for (const dep of missingRequired) {
      warnUi(ui, `${dep.name} is required — ${dep.installHint || "see https://bun.sh"}`);
    }
    warnUi(ui, "Install the required tools, then re-run: bunx opencode-matrixx-v2 setup (https://bun.sh)");
    finish(ui, "Setup stopped: missing required dependencies");
    return earlyResult(false);
  }

  ui.note([formatDepReport(required), "", "Optional:", formatDepReport(optional)].join("\n"), "Dependencies");

  const outcomes: InstallOutcome[] = [];
  const platform = getPlatform();
  const missingOptional = optional.filter((dep) => !dep.found);
  let chosen = selectInstallable(missingOptional, platform, undefined, opts.deps?.isInstalled);
  if (opts.installOptional) chosen = dedupeSpecs([...chosen, ...optInSpecs(missingOptional, platform)]);

  const missingConsent = opts.nonInteractive === true && !opts.yes && !opts.dryRun;

  if (missingConsent) {
    chosen = [];
    ui.note(NO_TTY_SKIP_NOTICE, "Installs");
  } else if (opts.noInstall) {
    ui.note("Skipping dependency installs", "Installs");
    chosen = [];
  } else {
    await runSpecs(chosen, runner, opts, outcomes, ui);
  }

  const installedNow = new Set(outcomes.filter((outcome) => outcome.status === "installed").map((outcome) => outcome.dep));
  const interactive = !opts.nonInteractive && isInteractive();
  const installableForPrompts = chosen.filter((spec) => !installedNow.has(spec.dep));
  const prompted = await prompts(optional, {
    yes: opts.yes || !interactive,
    installable: installableForPrompts,
    ui,
  });
  const state = toState(prompted);

  if (!missingConsent && !opts.noInstall && prompted.installs.length > 0) {
    const done = new Set(outcomes.map((outcome) => outcome.dep));
    const extra = dedupeSpecs(
      prompted.installs
        .filter((dep) => !done.has(dep))
        .map((dep) => specForDep(dep))
        .filter((spec): spec is InstallSpec => spec !== undefined && platformCompatible(spec, platform)),
    );
    await runSpecs(extra, runner, opts, outcomes, ui);
  }

  const existing = readExistingConfig(matrixxPath);
  const presetResult = await runPresetWizard({
    skip: (opts.skipPresets ?? false) || opts.yes || Boolean(existing?.model_presets),
  });
  if (presetResult.status === "no-providers") {
    warnUi(ui, presetResult.error);
    finish(ui, "Setup stopped: no connected providers");
    return earlyResult(false, outcomes);
  }
  const stateWithPreset: SetupState =
    presetResult.status === "generated"
      ? { ...state, preset: { name: presetResult.name, preset: presetResult.preset } }
      : state;

  const nextConfig = buildMatrixxConfig(stateWithPreset, existing);
  let wroteConfig = true;
  if (existing && !opts.yes && !opts.nonInteractive && !opts.dryRun) {
    const changedKeys = diffTopLevelKeys(existing, nextConfig);
    const summary = changedKeys.length > 0 ? changedKeys.map((key) => `• ${key}`).join("\n") : "no changes";
    ui.note(summary, "Config changes (added/changed)");
    wroteConfig = await ui.confirm({
      message: "Update existing matrixx.jsonc? (backup will be created)",
      initialValue: true,
    });
    if (!wroteConfig) ui.note(`Kept existing config at ${matrixxPath}`, "Config");
  }
  if (wroteConfig) {
    await writeMatrixxConfig(matrixxPath, nextConfig, { dryRun: opts.dryRun, backup: true });
    ui.note(`${opts.dryRun ? "would write" : "wrote"} ${matrixxPath}`, "Config");
  }

  let syncPath = opencodePath;
  try {
    const sync = await syncOpencodePlugins(state, { dryRun: opts.dryRun, local: opts.local, cwd: process.cwd() });
    syncPath = sync.path;
    const syncLabel = sync.changed ? "registered" : "already up to date";
    ui.note(`${sync.path}: ${syncLabel}${opts.dryRun ? " (dry run)" : ""}`, "OpenCode plugins");
  } catch (err) {
    const reason = describeSyncFailure(err);
    if (reason === null) throw err;
    warnUi(
      ui,
      `Matrixx config ${opts.dryRun ? "not written (dry run)" : `written to ${matrixxPath}`}. ` +
        `OpenCode plugin NOT registered in ${opencodePath} — ${reason}. Fix that file and re-run setup.`,
    );
    finish(ui, "Setup incomplete: the OpenCode plugin was not registered");
    return { ok: false, configPath: matrixxPath, opencodeConfigPath: opencodePath, outcomes, doctorOk: false };
  }

  const refreshedOptional = (opts.deps?.statuses ? opts.deps.statuses().optional : optional).map((dep) =>
    outcomes.some((outcome) => outcome.dep === dep.name && outcome.status === "installed")
      ? { ...dep, found: true }
      : dep,
  );
  const markitdownFound = refreshedOptional.some((dep) => dep.name === MARKITDOWN_DEP && dep.found);
  const wantsPrewarm =
    opts.prewarm === true ||
    (!opts.yes && interactive && !opts.dryRun && (await ui.confirm({
      message: "Warm the MarkItDown cache now? (first run downloads ~100 MB)",
      initialValue: false,
    })));
  if (!missingConsent && !opts.noInstall && !opts.dryRun && markitdownFound && wantsPrewarm) {
    const prewarm = await prewarmMarkitdown(runner, { dryRun: opts.dryRun });
    if (prewarm.ok) ui.note(prewarm.detail, "Prewarm");
    else warnUi(ui, `Prewarm failed: ${prewarm.detail}`);
  }

  let doctorOk = true;
  try {
    const report = await doctor({ category: "installation" });
    doctorOk = report.summary.failed === 0;
    ui.note(formatDoctorReport(report), "Doctor (installation)");
    if (!doctorOk) warnUi(ui, `Doctor reported ${report.summary.failed} failure(s)`);
  } catch (err) {
    doctorOk = false;
    warnUi(ui, `Doctor failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  finish(ui, `Done${opts.dryRun ? " (dry run)" : ""}. Next: run \`opencode\`, then \`/start-work\`.`);
  return { ok: true, configPath: matrixxPath, opencodeConfigPath: syncPath, outcomes, doctorOk };
}
