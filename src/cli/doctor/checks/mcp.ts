import type { CheckResult, DoctorCheck } from "../types"

function checkUvxVersion(): string | null {
  try {
    const r = Bun.spawnSync(["uvx", "--version"], { stdout: "pipe", stderr: "pipe" })
    if (r.exitCode === 0) return r.stdout.toString().trim().split("\n")[0]?.replace(/^uvx\s+/i, "") || "unknown"
  } catch {}
  return null
}

export const mcpPrerequisitesCheck: DoctorCheck = {
  name: "mcp-prerequisites",
  category: "dependencies",
  check: (): CheckResult => {
    const uvxVersion = checkUvxVersion()
    if (!uvxVersion) {
      return {
        name: "mcp-prerequisites",
        status: "warn",
        message: "uvx (uv) not found — document_to_markdown is unavailable until it is installed",
        detail:
          "→ fix: Install uv/uvx: curl -LsSf https://astral.sh/uv/install.sh | sh\n" +
          "The converter backend is optional; everything else works without it.",
      }
    }
    return {
      name: "mcp-prerequisites",
      status: "pass",
      message: `uvx ${uvxVersion} found; document_to_markdown backend available`,
      detail: "The first conversion downloads the pinned markitdown backend.",
    }
  },
}
