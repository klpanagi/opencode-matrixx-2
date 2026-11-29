/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { BASH_BLOCK_MESSAGE, READ_BLOCK_MESSAGE } from "../../../src/hooks/document-reader-guard/constants"
import { createDocumentReaderGuardHook } from "../../../src/hooks/document-reader-guard/hook"
import { createToolExecuteBeforeHandler } from "../../../src/plugin/tool/tool-execute-before"

const WORKSPACE = "/tmp/document-reader-guard-wiring"

function makeHandler(hooks: Record<string, unknown>) {
  return createToolExecuteBeforeHandler({
    ctx: { directory: WORKSPACE } as never,
    hooks: hooks as never,
  })
}

function wiring() {
  return makeHandler({ documentReaderGuard: createDocumentReaderGuardHook({ directory: WORKSPACE } as never) })
}

describe("tool-execute-before: documentReaderGuard wired into the blocking chain", () => {
  test("rejects Read on a PDF through the full handler (filePath key)", async () => {
    //#given the real guard wired into the dispatcher
    const handler = wiring()

    //#when a generic Read targets a PDF
    const input = { tool: "read", sessionID: "ses_1", callID: "call_1" }
    const output = { args: { filePath: "/tmp/document-reader-guard-wiring/quarterly.pdf" } }

    //#then the guard rejection propagates out of the handler
    await expect(handler(input, output)).rejects.toThrow(READ_BLOCK_MESSAGE)
  })

  test("rejects Read on a PDF when the path arrives under the `path` key", async () => {
    //#given the real guard wired into the dispatcher
    const handler = wiring()

    //#when Read receives the path under the alternate argument name
    const input = { tool: "read", sessionID: "ses_1", callID: "call_1" }
    const output = { args: { path: "/tmp/document-reader-guard-wiring/deck.pptx" } }

    //#then the guard still fires
    await expect(handler(input, output)).rejects.toThrow(READ_BLOCK_MESSAGE)
  })

  test("rejects a pdftotext shell command through the full handler", async () => {
    //#given the real guard wired into the dispatcher
    const handler = wiring()

    //#when the shell tool extracts a PDF via CLI
    const input = { tool: "shell", sessionID: "ses_1", callID: "call_1" }
    const output = { args: { command: "pdftotext quarterly.pdf -" } }

    //#then the bash-CLI branch rejects it
    await expect(handler(input, output)).rejects.toThrow(BASH_BLOCK_MESSAGE)
  })

  test("rejects the legacy `bash` tool name as well", async () => {
    //#given the real guard wired into the dispatcher
    const handler = wiring()

    //#when a V1-style bash tool call reads a document
    const input = { tool: "bash", sessionID: "ses_1", callID: "call_1" }
    const output = { args: { command: "markitdown report.docx" } }

    //#then the guard fires on both spellings
    await expect(handler(input, output)).rejects.toThrow(BASH_BLOCK_MESSAGE)
  })

  test("lets a normal text Read through untouched", async () => {
    //#given the real guard wired into the dispatcher
    const handler = wiring()

    //#when Read targets a markdown file
    const input = { tool: "read", sessionID: "ses_1", callID: "call_1" }
    const output = { args: { filePath: "/tmp/document-reader-guard-wiring/notes.md" } }

    //#then nothing rejects
    await expect(handler(input, output)).resolves.toBeUndefined()
  })

  test("degrades gracefully when the hook is disabled", async () => {
    //#given the dispatcher built without the guard (isHookEnabled false)
    const handler = makeHandler({})

    //#when a PDF Read arrives
    const input = { tool: "read", sessionID: "ses_1", callID: "call_1" }
    const output = { args: { filePath: "/tmp/document-reader-guard-wiring/quarterly.pdf" } }

    //#then the optional chain stays inert instead of throwing
    await expect(handler(input, output)).resolves.toBeUndefined()
  })
})
