/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { deleteJsoncPath, modifyJsoncText, setJsoncPath } from "../../../src/shared/text/jsonc-edit"

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "jsonc-edit-"))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe("modifyJsoncText", () => {
  test("preserves a line comment", () => {
    //#given a document with a line comment above an existing key
    const text = '{\n  // keep me\n  "a": 1\n}\n'

    //#when a sibling key is added
    const output = modifyJsoncText(text, ["b"], 2)

    //#then the comment survives and the new key is added
    expect(output).toBe('{\n  // keep me\n  "a": 1,\n  "b": 2\n}\n')
  })

  test("preserves a block comment", () => {
    //#given a document with a block comment
    const text = '{\n  /* keep me */\n  "a": 1\n}\n'

    //#when a sibling key is added
    const output = modifyJsoncText(text, ["b"], 2)

    //#then the block comment survives
    expect(output).toBe('{\n  /* keep me */\n  "a": 1,\n  "b": 2\n}\n')
  })

  test("preserves a trailing comma", () => {
    //#given a document ending its object with a trailing comma
    const text = '{\n  "a": 1,\n}\n'

    //#when a sibling key is added
    const output = modifyJsoncText(text, ["b"], 2)

    //#then the trailing comma is still present
    expect(output).toBe('{\n  "a": 1,\n  "b": 2,\n}\n')
  })

  test("inserts a new key with two-space indentation", () => {
    //#given a nested object
    const text = '{\n  "outer": {\n    "a": 1\n  }\n}\n'

    //#when a key is added to the nested object
    const output = modifyJsoncText(text, ["outer", "b"], 2)

    //#then the inserted line is indented with two spaces per level
    expect(output).toBe('{\n  "outer": {\n    "a": 1,\n    "b": 2\n  }\n}\n')
  })

  test("throws on malformed JSON", () => {
    //#given malformed JSONC text
    const text = "{ not json"

    //#when the text is edited
    const attempt = () => modifyJsoncText(text, ["a"], 1)

    //#then a parse error is thrown instead of corrupting the text
    expect(attempt).toThrow(SyntaxError)
    expect(attempt).toThrow(/JSONC parse error/)
  })
})

describe("setJsoncPath", () => {
  test("reports changed=false when the value already matches", () => {
    //#given a file whose key already holds the requested value
    const dir = makeTempDir()
    const filePath = join(dir, "opencode.jsonc")
    const original = '{\n  "theme": "dark" // user choice\n}\n'
    writeFileSync(filePath, original)

    //#when the same value is set
    const result = setJsoncPath(filePath, ["theme"], "dark")

    //#then nothing is reported as changed
    expect(result.changed).toBe(false)
    expect(result.content).toBe(original)
  })

  test("returns updated content for an existing file", () => {
    //#given a file with a comment
    const dir = makeTempDir()
    const filePath = join(dir, "opencode.jsonc")
    writeFileSync(filePath, '{\n  // note\n  "a": 1\n}\n')

    //#when a value changes
    const result = setJsoncPath(filePath, ["a"], 2)

    //#then the content reflects the change while keeping the comment
    expect(result.changed).toBe(true)
    expect(result.content).toContain("// note")
    expect(result.content).toContain('"a": 2')
  })

  test("starts from an empty object when the file is missing", () => {
    //#given a path that does not exist
    const dir = makeTempDir()
    const filePath = join(dir, "missing.jsonc")

    //#when a value is set
    const result = setJsoncPath(filePath, ["a"], 1)

    //#then the content is derived from an empty object
    expect(result.changed).toBe(true)
    expect(result.content).toBe('{\n  "a": 1\n}')
  })
})

describe("deleteJsoncPath", () => {
  test("removes the key from the file", () => {
    //#given a file with two keys
    const dir = makeTempDir()
    const filePath = join(dir, "opencode.jsonc")
    writeFileSync(filePath, '{\n  "a": 1,\n  "b": 2\n}\n')

    //#when one key is deleted
    deleteJsoncPath(filePath, ["a"])

    //#then only the other key remains
    expect(readFileSync(filePath, "utf-8")).toBe('{\n  "b": 2\n}\n')
  })

  test("leaves a missing file absent", () => {
    //#given a path that does not exist
    const dir = makeTempDir()
    const filePath = join(dir, "missing.jsonc")

    //#when a key is deleted
    deleteJsoncPath(filePath, ["a"])

    //#then no file is created
    expect(() => readFileSync(filePath, "utf-8")).toThrow()
  })
})
