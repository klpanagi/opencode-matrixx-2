/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"

import {
  CODE_GRAPH_DEFAULT_MAX_FILES,
  CODE_GRAPH_DEFAULT_OUTPUT_PATH,
  CODE_GRAPH_DEFAULT_SEARCH_LIMIT,
  CODE_GRAPH_LANGUAGE_EXTENSIONS,
  CODE_GRAPH_MAX_SEARCH_LIMIT,
  CODE_GRAPH_SCHEMA_VERSION,
  CODE_GRAPH_SKIP_DIRS,
  SHIPPED_GRAMMARS,
} from "../../../src/features/code-graph/constants"
import { CODE_GRAPH_ERROR_CODES } from "../../../src/features/code-graph/types"

describe("code-graph constants", () => {
  describe("defaults", () => {
    test("default output path points into the project-scoped .matrixx directory", () => {
      //#given
      const output = CODE_GRAPH_DEFAULT_OUTPUT_PATH

      //#when
      const isProjectScoped = output.startsWith(".matrixx/")

      //#then
      expect(output).toBe(".matrixx/code-graph/knowledge-graph.json")
      expect(isProjectScoped).toBe(true)
    })

    test("default max_files matches the config schema default (2000)", () => {
      //#given
      const maxFiles = CODE_GRAPH_DEFAULT_MAX_FILES

      //#when
      const isPositiveInt = Number.isInteger(maxFiles) && maxFiles > 0

      //#then
      expect(maxFiles).toBe(2000)
      expect(isPositiveInt).toBe(true)
    })

    test("graph schema version is a positive integer", () => {
      //#given
      const version = CODE_GRAPH_SCHEMA_VERSION

      //#when
      const isPositiveInt = Number.isInteger(version) && version > 0

      //#then
      expect(isPositiveInt).toBe(true)
    })
  })

  describe("search limit bounds", () => {
    test("default limit is 10 and max limit is 25 with default below max", () => {
      //#given
      const defaultLimit = CODE_GRAPH_DEFAULT_SEARCH_LIMIT
      const maxLimit = CODE_GRAPH_MAX_SEARCH_LIMIT

      //#when
      const isBounded = Number.isInteger(defaultLimit) && Number.isInteger(maxLimit) && defaultLimit > 0

      //#then
      expect(defaultLimit).toBe(10)
      expect(maxLimit).toBe(25)
      expect(isBounded).toBe(true)
      expect(defaultLimit).toBeLessThanOrEqual(maxLimit)
    })
  })

  describe("shipped grammar map", () => {
    test("covers exactly the 8 shipped languages", () => {
      //#given
      const expected = ["typescript", "tsx", "javascript", "jsx", "python", "go", "rust", "java"].sort()

      //#when
      const actual = Object.keys(SHIPPED_GRAMMARS).sort()

      //#then
      expect(actual).toEqual(expected)
    })

    test("every entry pairs a tree-sitter grammar package with a .wasm filename", () => {
      //#given
      const entries = Object.values(SHIPPED_GRAMMARS)

      //#when
      const allWellFormed = entries.every(
        (entry) => entry.grammarPackage.startsWith("tree-sitter-") && entry.wasmFile.endsWith(".wasm"),
      )

      //#then
      expect(entries.length).toBe(8)
      expect(allWellFormed).toBe(true)
    })

    test("typescript and tsx share tree-sitter-typescript; jsx maps to tree-sitter-javascript", () => {
      //#given
      const ts = SHIPPED_GRAMMARS.typescript
      const tsx = SHIPPED_GRAMMARS.tsx
      const jsx = SHIPPED_GRAMMARS.jsx

      //#when
      const tsFamilySharesPackage = ts.grammarPackage === tsx.grammarPackage
      const wasmFilesDiffer = ts.wasmFile !== tsx.wasmFile

      //#then
      expect(ts.grammarPackage).toBe("tree-sitter-typescript")
      expect(tsx.wasmFile).toBe("tree-sitter-tsx.wasm")
      expect(tsFamilySharesPackage).toBe(true)
      expect(wasmFilesDiffer).toBe(true)
      expect(jsx.grammarPackage).toBe("tree-sitter-javascript")
      expect(jsx.wasmFile).toBe("tree-sitter-javascript.wasm")
    })
  })

  describe("language extension map", () => {
    test("covers ts/tsx/js/jsx/py/go/rs/java source extensions", () => {
      //#given
      const required = ["ts", "tsx", "js", "jsx", "py", "go", "rs", "java"] as const

      //#when
      const missing = required.filter((ext) => !(ext in CODE_GRAPH_LANGUAGE_EXTENSIONS))

      //#then
      expect(missing).toEqual([])
      expect(CODE_GRAPH_LANGUAGE_EXTENSIONS.ts).toBe("typescript")
      expect(CODE_GRAPH_LANGUAGE_EXTENSIONS.tsx).toBe("tsx")
      expect(CODE_GRAPH_LANGUAGE_EXTENSIONS.js).toBe("javascript")
      expect(CODE_GRAPH_LANGUAGE_EXTENSIONS.jsx).toBe("jsx")
      expect(CODE_GRAPH_LANGUAGE_EXTENSIONS.py).toBe("python")
      expect(CODE_GRAPH_LANGUAGE_EXTENSIONS.go).toBe("go")
      expect(CODE_GRAPH_LANGUAGE_EXTENSIONS.rs).toBe("rust")
      expect(CODE_GRAPH_LANGUAGE_EXTENSIONS.java).toBe("java")
    })
  })

  describe("skip directories", () => {
    test("includes .matrixx, dist, node_modules and .git among skip dirs", () => {
      //#given
      const required = ["node_modules", ".git", ".matrixx", "dist", "build"] as const

      //#when
      const missing = required.filter((dir) => !CODE_GRAPH_SKIP_DIRS.includes(dir))

      //#then
      expect(missing).toEqual([])
    })

    test("contains no duplicates and all non-empty entries", () => {
      //#given
      const dirs = CODE_GRAPH_SKIP_DIRS

      //#when
      const unique = new Set(dirs)

      //#then
      expect(unique.size).toBe(dirs.length)
      expect(dirs.every((dir) => dir.length > 0)).toBe(true)
      expect(dirs).toContain("coverage")
      expect(dirs).toContain("__pycache__")
    })
  })

  describe("error codes", () => {
    test("exposes the GRAPH_MISSING, OUTPUT_PATH_INVALID and NO_FILES codes", () => {
      //#given
      const codes = CODE_GRAPH_ERROR_CODES

      //#when
      const hasRequired = ["GRAPH_MISSING", "OUTPUT_PATH_INVALID", "NO_FILES"].every((code) =>
        codes.includes(code as (typeof codes)[number]),
      )

      //#then
      expect(hasRequired).toBe(true)
    })
  })
})
