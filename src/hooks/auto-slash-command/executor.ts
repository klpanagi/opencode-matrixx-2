import { existsSync, readdirSync, readFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { buildBuiltinCommandEntries } from "../../features/builtin-commands/commands.transform"
import { validateCommandArguments } from "../../features/builtin-commands/security-audit-args"
import type { CommandFrontmatter } from "../../features/command-loader/types"
import {
  buildExpansionSecurity,
  type CommandExpansionSecurity,
  getOpenCodeConfigDir,
  log,
  parseFrontmatter,
  resolveCommandsInText,
  resolveFileReferencesInText,
} from "../../shared"
import { isMarkdownFile } from "../../shared/io/file-utils"
import { sanitizeModelField } from "../../shared/model/model-sanitizer"
import type { BuiltinSkill } from "../../skills"
import type { ParsedSlashCommand } from "./types"

interface CommandScope {
  type: "user" | "project" | "opencode" | "opencode-project" | "skill" | "builtin" | "plugin"
}

interface CommandMetadata {
  name: string
  description: string
  argumentHint?: string
  model?: string
  agent?: string
  subtask?: boolean
}

interface CommandInfo {
  name: string
  path?: string
  metadata: CommandMetadata
  content?: string
  scope: CommandScope["type"]
}

function discoverCommandsFromDir(commandsDir: string, scope: CommandScope["type"]): CommandInfo[] {
  if (!existsSync(commandsDir)) {
    return []
  }

  const entries = readdirSync(commandsDir, { withFileTypes: true })
  const commands: CommandInfo[] = []

  for (const entry of entries) {
    if (!isMarkdownFile(entry)) continue

    const commandPath = join(commandsDir, entry.name)
    const commandName = basename(entry.name, ".md")

    try {
      const content = readFileSync(commandPath, "utf-8")
      const { data, body } = parseFrontmatter<CommandFrontmatter>(content)

      const isOpencodeSource = scope === "opencode" || scope === "opencode-project"
      const metadata: CommandMetadata = {
        name: commandName,
        description: data.description || "",
        argumentHint: data["argument-hint"],
        model: sanitizeModelField(data.model, isOpencodeSource ? "opencode" : "other"),
        agent: data.agent,
        subtask: Boolean(data.subtask),
      }

      commands.push({
        name: commandName,
        path: commandPath,
        metadata,
        content: body,
        scope,
      })
    } catch {
    }
  }

  return commands
}

function skillToCommandInfo(skill: BuiltinSkill): CommandInfo {
  return {
    name: skill.name,
    path: undefined,
    metadata: {
      name: skill.name,
      description: skill.description || "",
      argumentHint: skill.argumentHint,
      model: skill.model,
      agent: skill.agent,
      subtask: skill.subtask,
    },
    content: skill.template,
    scope: "skill",
  }
}

export interface ExecutorOptions {
  skills?: BuiltinSkill[]
  commands?: CommandInfo[]
  execFn?: (command: string) => Promise<string>
  security?: CommandExpansionSecurity
  sessionID?: string
  timestamp?: string
  directory?: string
}
export function substituteCommandTokens(text: string, args: string, options?: ExecutorOptions): string {
  // Function replacements: user-controlled args must never be interpreted as
  // replacement patterns ($&, $', $`, $1 ... would splice template text in).
  let out = text.replace(/\$ARGUMENTS/g, () => args)
  if (options?.sessionID !== undefined) {
    const sessionID = options.sessionID
    out = out.replace(/\$SESSION_ID/g, () => sessionID)
  }
  const timestamp = options?.timestamp ?? new Date().toISOString()
  out = out.replace(/\$TIMESTAMP/g, () => timestamp)
  return out
}

/**
 * Ownership rule: the hook expands only matrixx-owned scopes (builtin,
 * markdown command dirs, skills). Plugin-scope commands belong to other
 * plugins and must fall through so the owning plugin handles them natively —
 * claiming them renders instruction-less blocks (e.g. /dcp-compress). Empty
 * templates are declined in every scope for the same reason.
 */
export function isHookOwnedCommand(cmd: { scope: string; content?: string }): boolean {
  if (cmd.scope === "plugin") return false
  return (cmd.content?.trim().length ?? 0) > 0
}

async function discoverAllCommands(options?: ExecutorOptions): Promise<CommandInfo[]> {
  if (options?.commands) {
    return options.commands
  }
  const configDir = getOpenCodeConfigDir({ binary: "opencode" })
  const opencodeGlobalDir = join(configDir, "command")
  const opencodeProjectDir = join(process.cwd(), ".opencode", "command")

  const opencodeGlobalCommands = discoverCommandsFromDir(opencodeGlobalDir, "opencode")
  const opencodeProjectCommands = discoverCommandsFromDir(opencodeProjectDir, "opencode-project")
  const builtinCommandsMap = buildBuiltinCommandEntries()
  const builtinCommands: CommandInfo[] = Object.values(builtinCommandsMap).map(cmd => ({
    name: cmd.name,
    metadata: {
      name: cmd.name,
      description: cmd.description || "",
      model: cmd.model,
      agent: cmd.agent,
      subtask: cmd.subtask,
    },
    content: cmd.template,
    scope: "builtin",
  }))

  const skills = options?.skills ?? []
  const skillCommands = skills.map(skillToCommandInfo)

  return [
    ...builtinCommands,
    ...opencodeProjectCommands,
    ...opencodeGlobalCommands,
    ...skillCommands,
  ]
}

async function findCommand(commandName: string, options?: ExecutorOptions): Promise<CommandInfo | null> {
  const allCommands = await discoverAllCommands(options)
  return allCommands.find(
    (cmd) => cmd.name.toLowerCase() === commandName.toLowerCase() && isHookOwnedCommand(cmd)
  ) ?? null
}

async function formatCommandTemplate(cmd: CommandInfo, args: string, options?: ExecutorOptions): Promise<string> {
  const sections: string[] = []

  sections.push(`# /${cmd.name} Command\n`)

  if (cmd.metadata.description) {
    sections.push(`**Description**: ${cmd.metadata.description}\n`)
  }

  if (args) {
    sections.push(`**User Arguments**: ${args}\n`)
  }

  if (cmd.metadata.model) {
    sections.push(`**Model**: ${cmd.metadata.model}\n`)
  }

  if (cmd.metadata.agent) {
    sections.push(`**Agent**: ${cmd.metadata.agent}\n`)
  }

  sections.push(`**Scope**: ${cmd.scope}\n`)
  sections.push("---\n")
  sections.push("## Command Instructions\n")

  const content = cmd.content || ""

  const commandDir = cmd.path ? dirname(cmd.path) : process.cwd()
  const { policy, allowFileRefs } = buildExpansionSecurity(cmd.scope, cmd.name, options?.security)
  const withFileRefs = await resolveFileReferencesInText(content, {
    cwd: commandDir,
    allowFileRefs,
    maxBytes: options?.security?.file_reference?.max_bytes,
    maxTotalBytes: options?.security?.file_reference?.max_total_bytes,
  })
  const resolvedContent = await resolveCommandsInText(withFileRefs, {
    policy,
    execFn: options?.execFn,
    onBlocked: () => log("[command-expansion] Blocked shell expansion", { command: cmd.name, scope: cmd.scope }),
  })
  sections.push(substituteCommandTokens(resolvedContent.trim(), args, options))

  if (args) {
    sections.push("\n\n---\n")
    sections.push("## User Request\n")
    sections.push(args)
  }

  return sections.join("\n")
}

interface ExecuteResult {
  success: boolean
  replacementText?: string
  error?: string
}

export async function executeSlashCommand(parsed: ParsedSlashCommand, options?: ExecutorOptions): Promise<ExecuteResult> {
  const command = await findCommand(parsed.command, options)

  if (!command) {
    return {
      success: false,
      error: `Command "/${parsed.command}" not found in Matrixx command registry. The command may be registered by another plugin — try using it directly or check available commands with the slashcommand tool.`
    }
  }

  const argumentError = validateCommandArguments(command.name, parsed.args, options?.directory)
  if (argumentError) {
    return { success: false, error: argumentError }
  }
  try {
    const template = await formatCommandTemplate(command, parsed.args, options)
    return {
      success: true,
      replacementText: template,
    }
  } catch (err) {
    return {
      success: false,
      error: `Failed to load command "/${parsed.command}": ${err instanceof Error ? err.message : String(err)}`,
    }
  }
}
