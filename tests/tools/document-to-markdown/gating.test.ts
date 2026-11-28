/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { shouldEnableDocuments } from "../../../src/plugin/tool/tool-policy"

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "matrixx-documents-gating-"))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("shouldEnableDocuments", () => {
  test("auto-enables when a supported document exists and the backend is available", () => {
    //#given a workspace containing a PDF and an available backend
    writeFileSync(join(root, "spec.pdf"), "not a real pdf")

    //#when evaluating the gate without an override
    const enabled = shouldEnableDocuments(root, true, undefined)

    //#then the tool is auto-enabled
    expect(enabled).toBe(true)
  })

  test("stays off when the workspace has no supported document", () => {
    //#given an empty workspace and an available backend
    writeFileSync(join(root, "notes.txt.bak"), "irrelevant")

    //#when evaluating the gate without an override
    const enabled = shouldEnableDocuments(root, true, undefined)

    //#then nothing is auto-enabled
    expect(enabled).toBe(false)
  })

  test("stays off when the backend is missing even though a document exists", () => {
    //#given a workspace with a document and no available backend
    writeFileSync(join(root, "report.docx"), "zip placeholder")

    //#when evaluating the gate without an override
    const enabled = shouldEnableDocuments(root, false, undefined)

    //#then the backend gate wins
    expect(enabled).toBe(false)
  })

  test("explicit true registers the tool without a document or a backend", () => {
    //#given an empty workspace and no backend
    //#when the user forces the gate on
    const enabled = shouldEnableDocuments(root, false, true)

    //#then the override wins
    expect(enabled).toBe(true)
  })

  test("explicit false disables the tool despite a document and a backend", () => {
    //#given a document and an available backend
    writeFileSync(join(root, "deck.pptx"), "zip placeholder")

    //#when the user forces the gate off
    const enabled = shouldEnableDocuments(root, true, false)

    //#then the override wins
    expect(enabled).toBe(false)
  })

  test("ignores an undefined directory", () => {
    //#given no workspace directory
    //#when evaluating the gate without an override
    const enabled = shouldEnableDocuments(undefined, true, undefined)

    //#then the tool stays off
    expect(enabled).toBe(false)
  })
})
