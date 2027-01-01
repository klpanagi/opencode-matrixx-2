/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { CodeGraphConfigSchema } from "../../src/config/schema/code-graph"
import {
  CODE_GRAPH_DEFAULT_MAX_FILES,
  CODE_GRAPH_DEFAULT_OUTPUT_PATH,
} from "../../src/features/code-graph/constants"
import { MatrixxConfigSchema } from "../../src/config/schema/matrixx-config"

describe("CodeGraphConfigSchema", () => {
  test("empty code_graph block yields all defaults", () => {
    //#given an empty code_graph block
    const input = { code_graph: {} }

    //#when parsed
    const result = CodeGraphConfigSchema.parse(input.code_graph)

    //#then defaults are applied
    expect(result.enabled).toBe(false)
    expect(result.max_files).toBe(2000)
    expect(result.output).toBe(".matrixx/code-graph/knowledge-graph.json")
    expect(result.languages).toBeUndefined()
  })

  test("enabled defaults to false (opt-in feature)", () => {
    //#given an empty code_graph block
    const input = {}

    //#when parsed
    const result = CodeGraphConfigSchema.parse(input)

    //#then enabled stays off
    expect(result.enabled).toBe(false)
  })

  test("schema defaults match the feature constants", () => {
    //#given
    const defaults = CodeGraphConfigSchema.parse({})

    //#when
    //#then
    expect(defaults.max_files).toBe(CODE_GRAPH_DEFAULT_MAX_FILES)
    expect(defaults.output).toBe(CODE_GRAPH_DEFAULT_OUTPUT_PATH)
  })

  test("accepts every shipped language name", () => {
    //#given the full shipped-language set
    const languages = [
      "typescript",
      "tsx",
      "javascript",
      "jsx",
      "python",
      "go",
      "rust",
      "java",
    ] as const

    //#when parsed
    const result = CodeGraphConfigSchema.safeParse({ languages: [...languages] })

    //#then validation succeeds unchanged
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.languages).toEqual([...languages])
    }
  })

  test("rejects language names outside the shipped enum", () => {
    //#given an unsupported language
    const input = { languages: ["cobol"] }

    //#when safe-parsed
    const result = CodeGraphConfigSchema.safeParse(input)

    //#then validation fails
    expect(result.success).toBe(false)
  })

  test("rejects non-positive max_files", () => {
    //#given an invalid max_files
    const input = { max_files: 0 }

    //#when safe-parsed
    const result = CodeGraphConfigSchema.safeParse(input)

    //#then validation fails
    expect(result.success).toBe(false)
  })

  test("rejects non-integer max_files", () => {
    //#given a fractional max_files
    const input = { max_files: 1.5 }

    //#when safe-parsed
    const result = CodeGraphConfigSchema.safeParse(input)

    //#then validation fails
    expect(result.success).toBe(false)
  })
})

describe("MatrixxConfigSchema code_graph wiring", () => {
  test("empty config parses with code_graph undefined", () => {
    //#given a minimal config
    const input = {}

    //#when parsed
    const result = MatrixxConfigSchema.parse(input)

    //#then code_graph is optional and undefined
    expect(result.code_graph).toBeUndefined()
  })

  test("code_graph block parses through the root schema", () => {
    //#given a code_graph block in root config
    const input = { code_graph: { enabled: true, max_files: 100 } }

    //#when parsed
    const result = MatrixxConfigSchema.parse(input)

    //#then the block is validated and defaults filled
    expect(result.code_graph?.enabled).toBe(true)
    expect(result.code_graph?.max_files).toBe(100)
    expect(result.code_graph?.output).toBe(".matrixx/code-graph/knowledge-graph.json")
  })

  test("invalid code_graph block is rejected at root level", () => {
    //#given an invalid code_graph block
    const input = { code_graph: { max_files: -1 } }

    //#when safe-parsed
    const result = MatrixxConfigSchema.safeParse(input)

    //#then validation fails
    expect(result.success).toBe(false)
  })
})
