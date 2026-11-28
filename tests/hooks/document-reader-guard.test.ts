/// <reference types="bun-types" />

import { describe, expect, test } from "bun:test"
import { BASH_BLOCK_MESSAGE, BLOCKED_PATTERNS, READ_BLOCK_MESSAGE } from "../../src/hooks/document-reader-guard/constants"
import { createDocumentReaderGuardHook } from "../../src/hooks/document-reader-guard/hook"
import type { MatrixxContext } from "../../src/plugin/tool/context"

function makeHook() {
  return createDocumentReaderGuardHook({ directory: "/tmp" } as unknown as MatrixxContext)
}

async function run(tool: string, args: Record<string, unknown>) {
  const hook = makeHook()
  const input = { tool, sessionID: "ses_1", callID: "call_1" }
  const output = { args }
  return hook["tool.execute.before"]?.(input, output)
}

async function captureError(tool: string, args: Record<string, unknown>): Promise<Error> {
  const error = await run(tool, args).then(
    () => undefined,
    (thrown: Error) => thrown,
  )
  expect(error).toBeInstanceOf(Error)
  return error as Error
}

describe("document-reader-guard: Read blocked on binary documents", () => {
  const blocked = ["report.pdf", "doc.docx", "doc.doc", "data.xlsx", "data.xls", "deck.pptx", "deck.ppt", "img.jpg", "img.jpeg", "img.png", "img.gif", "img.webp", "audio.mp3", "audio.wav"]
  for (const file of blocked) {
    test(`blocks Read on ${file}`, async () => {
      //#given a Read targeting a binary document
      //#when the guard runs
      const result = run("Read", { filePath: `/tmp/${file}` })
      //#then it throws the document_to_markdown redirect
      await expect(result).rejects.toThrow(READ_BLOCK_MESSAGE)
    })
  }

  test("blocks Read via path alias", async () => {
    //#given a Read using the path alias
    //#when the guard runs
    const result = run("Read", { path: "/tmp/report.pdf" })
    //#then it throws
    await expect(result).rejects.toThrow(READ_BLOCK_MESSAGE)
  })

  test("blocks Read case-insensitively", async () => {
    //#given an uppercase extension
    //#when the guard runs
    const result = run("Read", { filePath: "/tmp/REPORT.PDF" })
    //#then it throws
    await expect(result).rejects.toThrow(READ_BLOCK_MESSAGE)
  })

  test("Read block message names document_to_markdown and no file URI", async () => {
    //#given a Read on a PDF
    //#when the guard blocks
    const error = await captureError("Read", { filePath: "/tmp/report.pdf" })
    //#then the message points at the native path-based tool only
    expect(error.message).toBe(READ_BLOCK_MESSAGE)
    expect(error.message).toContain("document_to_markdown")
    expect(error.message).toContain("path-based")
    expect(error.message).not.toContain("file://")
    expect(error.message).not.toContain("document_reader_convert_to_markdown")
  })

  const allowed = ["notes.md", "notes.txt", "data.csv", "data.json", "data.xml", "page.html", "src/index.ts"]
  for (const file of allowed) {
    test(`allows Read on ${file}`, async () => {
      //#given a Read on plain text
      //#when the guard runs
      const result = run("Read", { filePath: `/tmp/${file}` })
      //#then it passes through
      await expect(result).resolves.toBeUndefined()
    })
  }

  test("passes a non-document Read through untouched", async () => {
    //#given a Read on source code
    //#when the guard runs
    const result = run("Read", { filePath: "/tmp/src/shared/index.ts" })
    //#then nothing is thrown and no message is attached
    await expect(result).resolves.toBeUndefined()
  })
})

describe("document-reader-guard: bash CLI bypasses blocked", () => {
  const blockedCommands = [
    "pdftotext /tmp/a.pdf out",
    "pdfinfo /tmp/a.pdf",
    "pandoc /tmp/report.docx -o out.md",
    "libreoffice --headless --convert-to pdf /tmp/a.docx",
    "cat /tmp/report.pdf",
    "head /tmp/report.pdf",
    "tail /tmp/report.pdf",
    "less /tmp/report.pdf",
    'python3 -c "import fitz" /tmp/a.pdf',
    'python -c "import pdfminer" /tmp/a.pdf',
    "python3 /tmp/read_docx.py /tmp/a.docx",
    "markitdown /tmp/report.pdf",
  ]
  for (const command of blockedCommands) {
    test(`blocks bash: ${command.slice(0, 40)}`, async () => {
      //#given a bash CLI bypass
      //#when the guard runs
      const result = run("bash", { command })
      //#then it throws the bash redirect
      await expect(result).rejects.toThrow(BASH_BLOCK_MESSAGE)
    })
  }

  test("bash block message names document_to_markdown and no file URI", async () => {
    //#given a pdftotext invocation
    //#when the guard blocks
    const error = await captureError("bash", { command: "pdftotext /tmp/a.pdf out" })
    //#then the message asks for a filesystem path on the native tool
    expect(error.message).toBe(BASH_BLOCK_MESSAGE)
    expect(error.message).toContain("document_to_markdown")
    expect(error.message).toContain("pdftotext")
    expect(error.message).not.toContain("file://")
    expect(error.message).not.toContain("document_reader_convert_to_markdown")
  })

  test("BLOCKED_PATTERNS covers CLI families", () => {
    //#given the constants module
    //#when inspecting patterns
    //#then every bypass family is represented
    const joined = BLOCKED_PATTERNS.map((rx) => rx.source).join("\n")
    for (const tool of ["pdftotext", "pdfinfo", "pandoc", "libreoffice", "cat", "head", "tail", "less", "python", "markitdown"]) {
      expect(joined).toContain(tool)
    }
  })

  const allowedCommands = ["ls -la /tmp", "grep -r foo src/", "cat /tmp/notes.md", "python3 -c \"print(1)\""]
  for (const command of allowedCommands) {
    test(`allows bash: ${command.slice(0, 40)}`, async () => {
      //#given an unrelated command
      //#when the guard runs
      const result = run("bash", { command })
      //#then it passes through
      await expect(result).resolves.toBeUndefined()
    })
  }
})

describe("document-reader-guard: legacy MCP tool no longer guarded", () => {
  test("passes the retired document_reader tool through untouched", async () => {
    //#given a stale document_reader tool call carrying a file URI
    //#when the guard runs
    const result = run("document_reader_convert_to_markdown", { uri: "file:///etc/passwd" })
    //#then no URI evaluation happens and nothing is thrown
    await expect(result).resolves.toBeUndefined()
  })
})

describe("document-reader-guard: shell CLI bypasses blocked (V2)", () => {
  test("blocks shell: cat binary document", async () => {
    //#given a shell CLI bypass on a binary document
    //#when the guard runs
    const result = run("shell", { command: "cat /tmp/report.pdf" })
    //#then it throws the bash redirect
    await expect(result).rejects.toThrow(BASH_BLOCK_MESSAGE)
  })

  test("allows shell: unrelated command", async () => {
    //#given an unrelated shell command
    //#when the guard runs
    const result = run("shell", { command: "ls -la /tmp" })
    //#then it passes through
    await expect(result).resolves.toBeUndefined()
  })
})
