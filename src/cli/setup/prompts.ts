import { basename } from "node:path";
import type { InstallSpec } from "./install-specs";
import type { DepStatus, DocumentsBackend, SetupState } from "./types";
import { defaultUi, isInteractive, type Ui } from "./ui";

export type PromptResult = SetupState & { installs: string[] };

export type SetupPromptOpts = {
  yes: boolean;
  installable?: InstallSpec[];
  ui?: Ui;
};

const DEFAULT_PROXY_URL = "http://127.0.0.1:8787";

export async function runSetupPrompts(deps: DepStatus[], opts: SetupPromptOpts): Promise<PromptResult> {
  if (opts.yes || (!opts.ui && !isInteractive())) {
    return {
      taskSystem: true,
      headroom: { enabled: false },
      rtk: { enabled: false },
      dcp: { enabled: false },
      contextMode: false,
      documentsBackend: "auto",
      installs: [],
    };
  }

  const ui = opts.ui ?? defaultUi;
  const installable = opts.installable ?? [];

  const missing = deps.filter((dep) => !dep.required && !dep.found);
  const missingNames = new Set(missing.map((dep) => dep.name));
  const installableMissing = installable.filter((spec) => missingNames.has(spec.dep));
  const installableNames = new Set(installableMissing.map((spec) => spec.dep));

  let installs: string[] = [];
  if (missing.length > 0) {
    if (installableMissing.length > 0) {
      const selected = await ui.multiselect({
        message: "Select dependencies to install:",
        options: installableMissing.map((spec) => ({ value: spec.dep, label: spec.dep })),
        initialValue: [],
      });
      if (selected.length > 0) {
        const runNow = await ui.confirm({ message: "Run selected installs now?", initialValue: true });
        installs = runNow ? selected : [];
      }
    }
    for (const dep of missing) {
      if (!installableNames.has(dep.name)) {
        ui.note(dep.installHint, `Run manually: ${dep.name}`);
      }
    }
  }

  const taskSystem = await ui.confirm({
    message: "Enable task system (tasks.enabled)?",
    initialValue: true,
  });

  const headroomEnabled = await ui.confirm({
    message: "Enable Headroom proxy compression?",
    initialValue: false,
  });
  let headroomProxyUrl: string | undefined;
  let headroomProject: string | undefined;
  if (headroomEnabled) {
    headroomProxyUrl = await ui.text({
      message: "Headroom proxyUrl?",
      initialValue: DEFAULT_PROXY_URL,
      validate: (value) => {
        if (!value) return undefined;
        try {
          new URL(value);
          return undefined;
        } catch {
          return "Invalid URL";
        }
      },
    });
    headroomProject = await ui.text({
      message: "Headroom project?",
      initialValue: basename(process.cwd()),
    });
  }

  const rtkEnabled = await ui.confirm({
    message: "Enable RTK bash rewriter?",
    initialValue: false,
  });
  let rtkBinaryPath: string | undefined;
  if (rtkEnabled) {
    rtkBinaryPath = await ui.text({
      message: "RTK binary path?",
      initialValue: "rtk",
    });
  }

  const dcpEnabled = await ui.confirm({
    message: "Enable DCP pruning tiers?",
    initialValue: false,
  });

  const contextMode = await ui.confirm({
    message: "Enable context-mode plugin?",
    initialValue: false,
  });

  const documentsBackend = await resolveDocumentsBackend(ui, deps);

  return {
    taskSystem,
    headroom: { enabled: headroomEnabled, proxyUrl: headroomProxyUrl, project: headroomProject },
    rtk: { enabled: rtkEnabled, binaryPath: rtkBinaryPath },
    dcp: { enabled: dcpEnabled },
    contextMode,
    documentsBackend,
    installs,
  };
}

async function resolveDocumentsBackend(ui: Ui, deps: DepStatus[]): Promise<DocumentsBackend> {
  const markitdown = deps.find((dep) => dep.name === "markitdown");
  if (!markitdown?.found) {
    ui.note("uvx not found; document conversion will use the builtin backend");
    return "auto";
  }
  return ui.select<DocumentsBackend>({
    message: "Document conversion backend?",
    options: [
      { value: "auto", label: "auto (recommended)", hint: "prefer MarkItDown via uvx, fall back to builtin" },
      { value: "markitdown", label: "markitdown", hint: "require MarkItDown; conversion fails without uvx" },
      { value: "builtin", label: "builtin", hint: "always in-process TypeScript backend" },
    ],
    initialValue: "auto",
  });
}
