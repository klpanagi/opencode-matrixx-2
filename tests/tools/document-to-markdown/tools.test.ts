import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { DOCUMENT_TOOL_NAME } from "../../../src/tools/document-to-markdown/constants"
import { createDocumentToMarkdownTool } from "../../../src/tools/document-to-markdown/tools"
import type { MatrixxToolContext } from "../../../src/shared/tool/define-tool"

function makeContext(directory: string, worktree: string = directory): MatrixxToolContext {
  return {
    sessionID: "ses-test",
    messageID: "msg-test",
    agent: "test",
    directory,
    worktree,
    abort: new AbortController().signal,
    metadata: () => undefined,
    ask: async () => undefined,
  }
}

let sandbox: string
let workspace: string

beforeAll(() => {
  sandbox = mkdtempSync(join(tmpdir(), "matrixx-doc-tool-"))
  workspace = join(sandbox, "workspace")
  mkdirSync(workspace)
  writeFileSync(join(sandbox, "outside.md"), "outside")
  writeFileSync(join(workspace, "note.md"), "hello")
})

afterAll(() => {
  rmSync(sandbox, { recursive: true, force: true })
})

describe("createDocumentToMarkdownTool", () => {
  test("uses the canonical tool name", () => {
    //#given / #when
    const tool = createDocumentToMarkdownTool(workspace)
    //#then
    expect(tool.name).toBe(DOCUMENT_TOOL_NAME)
    expect(tool.name).toBe("document_to_markdown")
  })

  test("description states local-path-only input, caps, extensions and untrusted output", () => {
    //#given / #when
    const tool = createDocumentToMarkdownTool(workspace)
    const description = tool.description.toLowerCase()
    //#then
    expect(description).toContain("filesystem path")
    expect(description).toContain("no uri")
    expect(description).toContain(".pdf")
    expect(description).toContain("untrusted")
    expect(description).toContain("200000")
  })

  test("validates args: non-empty path, integer max_chars and page-range pattern", () => {
    //#given / #when
    const tool = createDocumentToMarkdownTool(workspace)
    //#then
    expect(tool.args.path.safeParse("").success).toBe(false)
    expect(tool.args.path.safeParse("note.md").success).toBe(true)
    expect(tool.args.max_chars.safeParse(1.5).success).toBe(false)
    expect(tool.args.max_chars.safeParse(2000).success).toBe(true)
    expect(tool.args.pages.safeParse("1,3-5").success).toBe(true)
    expect(tool.args.pages.safeParse("all").success).toBe(false)
  })

  test("returns a named error string for a missing file instead of throwing", async () => {
    //#given a factory rooted at the workspace
    const tool = createDocumentToMarkdownTool(workspace)
    //#when
    const result = await tool.execute({ path: "missing.md" }, makeContext(workspace))
    //#then
    expect(typeof result).toBe("string")
    expect(result).toContain("document_to_markdown: path is not a regular file")
  })

  test("returns an E_OUTSIDE string for a path escaping the factory root", async () => {
    //#given a factory root different from the context directory
    const tool = createDocumentToMarkdownTool(workspace)
    //#when
    const result = await tool.execute({ path: "../outside.md" }, makeContext("/"))
    //#then
    expect(typeof result).toBe("string")
    expect(result).toContain("resolved path is outside the workspace root")
    expect(result).toContain(workspace)
  })

  test("falls back to the context worktree when no factory root is given", async () => {
    //#given no factory root and a context whose worktree is the workspace
    const tool = createDocumentToMarkdownTool()
    //#when
    const result = await tool.execute({ path: "../outside.md" }, makeContext("/", workspace))
    //#then
    expect(typeof result).toBe("string")
    expect(result).toContain("resolved path is outside the workspace root")
  })

  test("never throws on an unexpected internal failure", async () => {
    //#given a non-string path that bypasses schema validation
    const tool = createDocumentToMarkdownTool(workspace)
    const invalid = { path: undefined as unknown as string }
    //#when
    const result = await tool.execute(invalid, makeContext(workspace))
    //#then
    expect(typeof result).toBe("string")
    expect(result).toContain("document_to_markdown: conversion failed:")
  })
})


describe("createDocumentToMarkdownTool extra roots", () => {
  test("reads a document under a configured extra root", async () => {
    //#given a factory whose extra root is the sandbox (outside the workspace)
    const tool = createDocumentToMarkdownTool(workspace, "builtin", [sandbox])
    //#when reading a file that lives outside the workspace but inside the extra root
    const result = await tool.execute({ path: join(sandbox, "outside.md") }, makeContext(workspace))
    //#then
    expect(result).toContain("outside")
  })

  test("expands a leading ~ in an extra root", async () => {
    //#given an extra root expressed with ~ pointing at the home directory
    const tool = createDocumentToMarkdownTool(workspace, "builtin", ["~"])
    //#when reading a missing file directly under home
    const result = await tool.execute({ path: join(homedir(), "__matrixx_doc_probe__.md") }, makeContext(workspace))
    //#then containment passes (no E_OUTSIDE) and only the missing-file error is reported
    expect(result).toContain("path is not a regular file")
    expect(result).not.toContain("outside the workspace root")
  })
})
