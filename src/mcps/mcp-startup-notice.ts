import { getMcpStartupFailures, getMcpStartupWarnings } from "./mcp-startup-state"
import type { McpCreationFailure } from "./mcp-validator"

function buildFailureLine(failure: McpCreationFailure): string {
  return `[mcp-startup] ${failure.name} MCP is disabled: ${failure.error}`
}

export function buildMcpStartupNotice(
  failures: McpCreationFailure[],
  warnings: string[] = [],
): string | undefined {
  const lines = [...failures.map(buildFailureLine), ...warnings].filter(
    (line) => line.length > 0,
  )
  if (lines.length === 0) return undefined
  return lines.join("\n")
}

export function getMcpStartupNotice(): string | undefined {
  return buildMcpStartupNotice(getMcpStartupFailures(), getMcpStartupWarnings())
}
