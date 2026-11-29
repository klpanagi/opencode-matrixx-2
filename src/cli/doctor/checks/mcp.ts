import type { CheckResult, DoctorCheck } from "../types"

export const mcpPrerequisitesCheck: DoctorCheck = {
  name: "mcp-prerequisites",
  category: "dependencies",
  check: (): CheckResult => {
    return {
      name: "mcp-prerequisites",
      status: "pass",
      message: "no external MCP prerequisites required",
      detail: "Built-in MCPs need no external runtime; document formats convert in-process, or via the optional MarkItDown (uvx) backend when available.",
    }
  },
}
