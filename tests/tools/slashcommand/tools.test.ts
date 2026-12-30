import { describe, expect, it } from "bun:test"
import type { LoadedSkill } from "../../../src/features/opencode-skill-loader"
import { createSlashcommandTool } from "../../../src/tools/slashcommand/tools"
import type { CommandInfo } from "../../../src/tools/slashcommand/types"

function createMockCommand(name: string, description = ""): CommandInfo {
  return {
    name,
    metadata: {
      name,
      description: description || `Test command ${name}`,
    },
    scope: "builtin",
  }
}

function createMockSkill(name: string, description = ""): LoadedSkill {
  return {
    name,
    path: `/test/skills/${name}/SKILL.md`,
    resolvedPath: `/test/skills/${name}`,
    definition: {
      name,
      description: description || `Test skill ${name}`,
      template: "Test template",
    },
    scope: "opencode-project",
  }
}

describe("slashcommand tool - synchronous description", () => {
  it("includes only commands in description, not skills", () => {
    // given
    const commands = [createMockCommand("commit", "Create a git commit")]
    const skills = [createMockSkill("playwright", "Browser automation via Playwright MCP")]

    // when
    const tool = createSlashcommandTool({ commands, skills })

    // then
    expect(tool.description).toContain("commit")
    expect(tool.description).not.toContain("playwright")
  })

  it("lists all commands but excludes skills from description", () => {
    // given
    const commands = [
      createMockCommand("commit", "Git commit"),
      createMockCommand("plan", "Create plan"),
    ]
    const skills = [
      createMockSkill("playwright", "Browser automation"),
      createMockSkill("frontend-ui-ux", "Frontend design"),
      createMockSkill("git-master", "Git operations"),
    ]

    // when
    const tool = createSlashcommandTool({ commands, skills })

    // then
    expect(tool.description).toContain("commit")
    expect(tool.description).toContain("plan")
    expect(tool.description).not.toContain("playwright")
    expect(tool.description).not.toContain("frontend-ui-ux")
    expect(tool.description).not.toContain("git-master")
  })

  it("shows prefix-only description when both commands and skills are empty", () => {
    // given / #when
    const tool = createSlashcommandTool({ commands: [], skills: [] })

    // then - even with no items, description should be built synchronously (not just prefix)
    expect(tool.description).toContain("Load a skill")
  })

  it("includes user_message parameter documentation in description", () => {
    // given
    const commands = [createMockCommand("publish", "Publish package")]
    const skills: LoadedSkill[] = []

    // when
    const tool = createSlashcommandTool({ commands, skills })

    // then
    expect(tool.description).toContain("user_message")
    expect(tool.description).toContain("command='publish' user_message='patch'")
  })
})

describe("slashcommand tool security-audit validation", () => {
  it("returns the scope error instead of the template for invalid --scope", async () => {
    //#given a security-audit command entry
    const commands: CommandInfo[] = [
      {
        name: "security-audit",
        metadata: { name: "security-audit", description: "audit", argumentHint: "--scope=file|module|project" },
        scope: "builtin",
        content: "<user-request>$ARGUMENTS</user-request>",
      },
    ]
    const tool = createSlashcommandTool({ commands, skills: [] })
    //#when executed with an invalid scope
    const out = String(
      await tool.execute(
        { command: "security-audit", user_message: "--scope=bogus --target=src/index.ts" },
        { directory: process.cwd() } as never
      )
    )
    //#then the error is returned and no instructions are expanded
    expect(out).toBe("error: invalid --scope 'bogus' (expected file|module|project)")
    expect(out).not.toContain("Command Instructions")
  })
  it("expands security-audit for a valid file target", async () => {
    //#given a security-audit command entry
    const commands: CommandInfo[] = [
      {
        name: "security-audit",
        metadata: { name: "security-audit", description: "audit" },
        scope: "builtin",
        content: "<user-request>$ARGUMENTS</user-request>",
      },
    ]
    const tool = createSlashcommandTool({ commands, skills: [] })
    //#when executed with a valid file target
    const out = String(
      await tool.execute(
        { command: "security-audit", user_message: "--scope=file --target=src/index.ts" },
        { directory: process.cwd() } as never
      )
    )
    //#then the template is returned
    expect(out).toContain("## Command Instructions")
  })
})
