/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test"
import {
  BASH_BLOCK_MESSAGE,
  BINARY_EXTENSIONS,
  BLOCKED_PATTERNS,
  HOOK_NAME,
  READ_BLOCK_MESSAGE,
} from "../../../src/hooks/document-reader-guard"

describe("document-reader-guard constants", () => {
  test("keeps the hook name for disabled_hooks compatibility", () => {
    //#given / #when / #then
    expect(HOOK_NAME).toBe("document-reader-guard")
  })

  test("Read message directs to document_to_markdown with a filesystem path", () => {
    //#given the Read block message
    //#when inspecting its guidance
    //#then it names the native tool and carries no URI vocabulary
    expect(READ_BLOCK_MESSAGE.startsWith("[document-reader-guard] BLOCKED")).toBe(true)
    expect(READ_BLOCK_MESSAGE).toContain("document_to_markdown")
    expect(READ_BLOCK_MESSAGE).toContain("path-based")
    expect(READ_BLOCK_MESSAGE).not.toContain("file://")
    expect(READ_BLOCK_MESSAGE).not.toContain("document_reader_convert_to_markdown")
  })

  test("bash message lists the blocked CLIs and points at the native tool", () => {
    //#given the bash block message
    //#when inspecting its guidance
    //#then it enumerates the CLI bypass families
    for (const cli of ["pdftotext", "pdfinfo", "pandoc", "libreoffice", "cat/head/tail", "markitdown"]) {
      expect(BASH_BLOCK_MESSAGE).toContain(cli)
    }
    expect(BASH_BLOCK_MESSAGE).toContain("document_to_markdown")
    expect(BASH_BLOCK_MESSAGE).not.toContain("file://")
    expect(BASH_BLOCK_MESSAGE).not.toContain("document_reader_convert_to_markdown")
  })

  test("keeps the binary extension and CLI pattern tables", () => {
    //#given / #when / #then
    expect(BINARY_EXTENSIONS).toContain(".pdf")
    expect(BINARY_EXTENSIONS).toContain(".docx")
    expect(BLOCKED_PATTERNS.length).toBeGreaterThan(0)
  })
})
