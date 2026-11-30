import type { ModelPreset } from "../../config/schema/model-presets"

export type Platform = "darwin" | "linux" | "win32";

export type DepStatus = {
  name: string;
  required: boolean;
  found: boolean;
  version?: string;
  installHint: string;
};

export type DocumentsBackend = "auto" | "markitdown" | "builtin";

export type InstallOutcome = {
  dep: string;
  status: "installed" | "failed" | "dry-run" | "verification-failed";
  detail?: string;
};

export type SetupState = {
  taskSystem: boolean;
  headroom: { enabled: boolean; proxyUrl?: string; project?: string };
  rtk: { enabled: boolean; binaryPath?: string };
  dcp: { enabled: boolean };
  contextMode: boolean;
  documentsBackend: DocumentsBackend;
  preset?: { name: string; preset: ModelPreset };
};

export const BUN_REQUIRED = "1.4.0";
export const OPENCODE_MIN = "1.0.150";
