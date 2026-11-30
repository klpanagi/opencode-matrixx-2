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

async function runSpecs(
  specs: InstallSpec[],
  runner: SpawnRunner,
  opts: SetupOptions,
  outcomes: InstallOutcome[],
  ui: Ui,
): Promise<void> {
  for (const spec of specs) {
    const outcome = await runDepInstall(spec, runner, { dryRun: opts.dryRun });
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
  let chosen = selectInstallable(missingOptional, platform);
  if (opts.installOptional) chosen = dedupeSpecs([...chosen, ...optInSpecs(missingOptional, platform)]);

  if (opts.noInstall) {
    ui.note("Skipping dependency installs", "Installs");
    chosen = [];
  } else {
    await runSpecs(chosen, runner, opts, outcomes, ui);
  }

  const interactive = !opts.nonInteractive && isInteractive();
  const prompted = await prompts(optional, { yes: opts.yes || !interactive, installable: chosen, ui });
  const state = toState(prompted);

  if (!opts.noInstall && prompted.installs.length > 0) {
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
  if (existing && !opts.yes && !opts.dryRun) {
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

  const sync = await syncOpencodePlugins(state, { dryRun: opts.dryRun, local: opts.local, cwd: process.cwd() });
  const syncLabel = sync.changed ? "registered" : "already up to date";
  ui.note(`${sync.path}: ${syncLabel}${opts.dryRun ? " (dry run)" : ""}`, "OpenCode plugins");

  const markitdownFound = optional.some((dep) => dep.name === MARKITDOWN_DEP && dep.found);
  const wantsPrewarm =
    opts.prewarm === true ||
    (!opts.yes && interactive && !opts.dryRun && (await ui.confirm({
      message: "Warm the MarkItDown cache now? (first run downloads ~100 MB)",
      initialValue: false,
    })));
  if (!opts.noInstall && markitdownFound && wantsPrewarm) {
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
  return { ok: true, configPath: matrixxPath, opencodeConfigPath: sync.path, outcomes, doctorOk };
}
