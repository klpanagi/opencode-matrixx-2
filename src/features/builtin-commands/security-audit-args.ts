import { existsSync, statSync } from "node:fs"
import { resolve } from "node:path"

export const SECURITY_AUDIT_SCOPES = ["file", "module", "project"] as const
export type SecurityAuditScope = (typeof SECURITY_AUDIT_SCOPES)[number]

export interface SecurityAuditArgs {
  scope: SecurityAuditScope
  target?: string
  full: boolean
  budget?: number
}

export type SecurityAuditParseResult =
  | { ok: true; value: SecurityAuditArgs }
  | { ok: false; error: string }

const SECURITY_AUDIT_COMMAND = "security-audit"

function tokenizeArgs(input: string): string[] {
  const tokens: string[] = []
  let current = ""
  let quote: string | null = null
  let hasToken = false
  for (const char of input) {
    if (quote !== null) {
      if (char === quote) {
        quote = null
      } else {
        current += char
      }
      continue
    }
    if (char === '"' || char === "'") {
      quote = char
      hasToken = true
      continue
    }
    if (/\s/.test(char)) {
      if (hasToken) {
        tokens.push(current)
        current = ""
        hasToken = false
      }
      continue
    }
    current += char
    hasToken = true
  }
  if (hasToken) tokens.push(current)
  return tokens
}

function isSecurityAuditScope(value: string): value is SecurityAuditScope {
  return (SECURITY_AUDIT_SCOPES as readonly string[]).includes(value)
}

function readFlagValue(tokens: string[], index: number, name: string): { value?: string; nextIndex: number } {
  const token = tokens[index] ?? ""
  const prefix = `--${name}=`
  if (token.startsWith(prefix)) return { value: token.slice(prefix.length), nextIndex: index + 1 }
  if (token === `--${name}`) {
    const candidate = tokens[index + 1]
    if (candidate !== undefined && !candidate.startsWith("--")) {
      return { value: candidate, nextIndex: index + 2 }
    }
    return { value: "", nextIndex: index + 1 }
  }
  return { nextIndex: index }
}

export function parseSecurityAuditArgs(args: string, cwd: string = process.cwd()): SecurityAuditParseResult {
  const tokens = tokenizeArgs(args)
  let rawScope: string | undefined
  let target: string | undefined
  let full = false
  let rawBudget: string | undefined
  let index = 0
  while (index < tokens.length) {
    const token = tokens[index] ?? ""
    if (token === "--full") {
      full = true
      index += 1
      continue
    }
    if (token.startsWith("--scope")) {
      const parsed = readFlagValue(tokens, index, "scope")
      rawScope = parsed.value
      index = parsed.nextIndex
      continue
    }
    if (token.startsWith("--target")) {
      const parsed = readFlagValue(tokens, index, "target")
      target = parsed.value || undefined
      index = parsed.nextIndex
      continue
    }
    if (token.startsWith("--budget")) {
      const parsed = readFlagValue(tokens, index, "budget")
      rawBudget = parsed.value
      index = parsed.nextIndex
      continue
    }
    index += 1
  }
  const scope = rawScope === undefined ? "file" : rawScope
  if (!isSecurityAuditScope(scope)) {
    return { ok: false, error: `error: invalid --scope '${scope}' (expected file|module|project)` }
  }
  if (rawBudget !== undefined) {
    if (!/^[1-9]\d*$/.test(rawBudget)) {
      return { ok: false, error: `error: invalid --budget '${rawBudget}' (expected positive integer)` }
    }
  }
  if (scope === "file" || scope === "module") {
    if (!target) {
      return { ok: false, error: `error: --target is required for --scope=${scope}` }
    }
  }
  if (target !== undefined) {
    const targetPath = resolve(cwd, target)
    if (!existsSync(targetPath)) {
      return { ok: false, error: `error: target not found: ${target}` }
    }
    const stat = statSync(targetPath)
    if (scope === "file" && !stat.isFile()) {
      return { ok: false, error: `error: target is not a file: ${target}` }
    }
    if (scope === "module" && !stat.isDirectory()) {
      return { ok: false, error: `error: target is not a directory: ${target}` }
    }
  }
  const value: SecurityAuditArgs = { scope, full }
  if (target !== undefined) value.target = target
  if (rawBudget !== undefined) value.budget = Number(rawBudget)
  return { ok: true, value }
}

export function validateCommandArguments(
  command: string,
  args: string,
  cwd?: string,
): string | null {
  if (command.toLowerCase() !== SECURITY_AUDIT_COMMAND) return null
  const result = parseSecurityAuditArgs(args, cwd)
  return result.ok ? null : result.error
}
