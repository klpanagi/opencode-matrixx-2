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
  test("auto-enables when a supported document exists", () => {
    //#given a workspace containing a PDF
    writeFileSync(join(root, "spec.pdf"), "not a real pdf")

    //#when evaluating the gate without an override
    const enabled = shouldEnableDocuments(root, undefined)

    //#then the tool is auto-enabled because the TypeScript backend is always present
    expect(enabled).toBe(true)
  })

  test("registers by default even when the workspace has no supported document", () => {
    //#given a workspace without a convertible document
    writeFileSync(join(root, "notes.txt.bak"), "irrelevant")

    //#when evaluating the gate without an override
    const enabled = shouldEnableDocuments(root, undefined)

    //#then the tool is registered by default so out-of-workspace documents stay readable
    expect(enabled).toBe(true)
  })

  test("explicit true registers the tool without a document", () => {
    //#given an empty workspace
    //#when the user forces the gate on
    const enabled = shouldEnableDocuments(root, true)

    //#then the override wins
    expect(enabled).toBe(true)
  })

  test("explicit false disables the tool despite a document", () => {
    //#given a supported document
    writeFileSync(join(root, "deck.pptx"), "zip placeholder")

    //#when the user forces the gate off
    const enabled = shouldEnableDocuments(root, false)

    //#then the override wins
    expect(enabled).toBe(false)
  })

  test("registers even when the directory is undefined", () => {
    //#given no workspace directory
    //#when evaluating the gate without an override
    const enabled = shouldEnableDocuments(undefined, undefined)

    //#then the tool is still registered by default
    expect(enabled).toBe(true)
  })
})
