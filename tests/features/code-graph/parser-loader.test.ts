/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"

import { SHIPPED_GRAMMARS } from "../../../src/features/code-graph/constants"
import {
  analyzeFiles,
  detectLanguage,
  GrammarLoader,
} from "../../../src/features/code-graph/parser"
import type { StructuralAnalysis } from "../../../src/features/code-graph/vendor/types"

function createStructure(name: string): StructuralAnalysis {
  return {
    functions: [{ name, lineRange: [1, 1], params: [] }],
    classes: [],
    imports: [],
    exports: [],
  }
}

function createFakeRuntime(options?: {
  parse?: (
    content: string,
    languageName: string | null,
  ) => { rootNode: { hasError: boolean }; delete(): void } | null
}) {
  const events = {
    initCalls: 0,
    loadedWasm: [] as string[],
    setLanguages: [] as string[],
    deletedTrees: 0,
  }

  class FakeParser {
    private languageName: string | null = null

    setLanguage(language: { name: string | null }) {
      this.languageName = language.name
      events.setLanguages.push(language.name ?? "unknown")
      return this
    }

    parse(content: string) {
      if (options?.parse) {
        const tree = options.parse(content, this.languageName)
        if (!tree) return null
        return {
          rootNode: tree.rootNode,
          delete: () => {
            events.deletedTrees += 1
            tree.delete()
          },
        }
      }
      return {
        rootNode: { hasError: false },
        delete: () => {
          events.deletedTrees += 1
        },
      }
    }
  }

  Object.assign(FakeParser, {
    init: async () => {
      events.initCalls += 1
    },
  })

  const runtime = {
    Parser: FakeParser,
    Language: {
      load: async (wasmPath: string) => {
        events.loadedWasm.push(wasmPath)
        return { name: wasmPath.split("/").pop() ?? wasmPath }
      },
    },
  }

  return { runtime, events }
}

function createFakeExtractor(structure: StructuralAnalysis) {
  return {
    languageIds: ["typescript", "javascript", "python", "go", "rust", "java"],
    extractStructure: () => structure,
    extractCallGraph: () => [],
  }
}

describe("code-graph parser loader", () => {
  describe("shipped grammar map", () => {
    test("matches the shipped grammar packages and wasm filenames", () => {
      //#given
      const expected = {
        typescript: { grammarPackage: "tree-sitter-typescript", wasmFile: "tree-sitter-typescript.wasm" },
        tsx: { grammarPackage: "tree-sitter-typescript", wasmFile: "tree-sitter-tsx.wasm" },
        javascript: { grammarPackage: "tree-sitter-javascript", wasmFile: "tree-sitter-javascript.wasm" },
        jsx: { grammarPackage: "tree-sitter-javascript", wasmFile: "tree-sitter-javascript.wasm" },
        python: { grammarPackage: "tree-sitter-python", wasmFile: "tree-sitter-python.wasm" },
        go: { grammarPackage: "tree-sitter-go", wasmFile: "tree-sitter-go.wasm" },
        rust: { grammarPackage: "tree-sitter-rust", wasmFile: "tree-sitter-rust.wasm" },
        java: { grammarPackage: "tree-sitter-java", wasmFile: "tree-sitter-java.wasm" },
      }

      //#when
      const actual = SHIPPED_GRAMMARS

      //#then
      expect(actual).toEqual(expected)
    })
  })

  describe("extension routing", () => {
    test("selects the language for every shipped extension", () => {
      //#given
      const cases: Array<[string, string]> = [
        ["src/app.ts", "typescript"],
        ["src/app.mts", "typescript"],
        ["src/app.cts", "typescript"],
        ["src/App.tsx", "tsx"],
        ["src/app.js", "javascript"],
        ["src/app.mjs", "javascript"],
        ["src/app.cjs", "javascript"],
        ["src/App.jsx", "jsx"],
        ["src/app.py", "python"],
        ["src/types.pyi", "python"],
        ["src/main.go", "go"],
        ["src/lib.rs", "rust"],
        ["src/App.java", "java"],
      ]

      //#when
      const routed = cases.map(([filePath]) => [filePath, detectLanguage(filePath)] as const)

      //#then
      for (const [index, [filePath, expected]] of cases.entries()) {
        expect(routed[index], filePath).toEqual([filePath, expected])
      }
    })

    test("normalizes case and returns null for unmapped or extensionless files", () => {
      //#given
      const upperCasePath = "src/APP.TS"
      const markdownPath = "README.md"
      const extensionlessPath = "src/Makefile"

      //#when
      const upperCase = detectLanguage(upperCasePath)
      const markdown = detectLanguage(markdownPath)
      const extensionless = detectLanguage(extensionlessPath)

      //#then
      expect(upperCase).toBe("typescript")
      expect(markdown).toBeNull()
      expect(extensionless).toBeNull()
    })
  })

  describe("lazy grammar loader", () => {
    test("does not resolve or initialize grammars until a language is requested and caches the parser", async () => {
      //#given
      const { runtime, events } = createFakeRuntime()
      const resolved: string[] = []
      const loader = new GrammarLoader({
        resolver: (specifier) => {
          resolved.push(specifier)
          return `/fake/${specifier}`
        },
        runtimeLoader: async () => runtime,
      })

      //#when
      const initBeforeLoad = events.initCalls
      const beforeLoad = resolved.length
      const first = await loader.loadParser("typescript")
      const second = await loader.loadParser("typescript")
      const javascript = await loader.loadParser("javascript")

      //#then
      expect(beforeLoad).toBe(0)
      expect(initBeforeLoad).toBe(0)
      expect(first.status).toBe("loaded")
      expect(second.status).toBe("loaded")
      expect(first.status === "loaded" && second.status === "loaded" ? first.parser === second.parser : false).toBe(true)
      expect(javascript.status).toBe("loaded")
      expect(events.initCalls).toBe(1)
      expect(events.loadedWasm).toEqual([
        "/fake/tree-sitter-typescript/tree-sitter-typescript.wasm",
        "/fake/tree-sitter-javascript/tree-sitter-javascript.wasm",
      ])
      expect(resolved).toEqual([
        "tree-sitter-typescript/tree-sitter-typescript.wasm",
        "tree-sitter-javascript/tree-sitter-javascript.wasm",
      ])
    })

    test("returns a skipped result instead of throwing when the runtime fails to initialize", async () => {
      //#given
      const loader = new GrammarLoader({
        resolver: () => "/fake/tree-sitter-go/tree-sitter-go.wasm",
        runtimeLoader: async () => {
          throw new Error("web-tree-sitter could not be loaded")
        },
      })

      //#when
      const result = await loader.loadParser("go")

      //#then
      expect(result.status).toBe("skipped")
      expect(result.status === "skipped" ? result.reason : "").toContain("web-tree-sitter could not be loaded")
      expect(result.status === "skipped" ? result.reason : "").toContain("tree-sitter-go/tree-sitter-go.wasm")
    })
  })

  describe("analyzeFiles", () => {
    test("skips a missing grammar without throwing and reports the skipped language", async () => {
      //#given
      const { runtime, events } = createFakeRuntime()
      const resolved: string[] = []
      const extractorLanguages: string[] = []
      const pythonStructure = createStructure("py_fn")

      //#when
      const result = await analyzeFiles(
        [
          { path: "src/lib.rs", content: "fn main() {}" },
          { path: "src/other.rs", content: "fn other() {}" },
          { path: "src/app.py", content: "def py_fn():\n    pass\n" },
        ],
        {
          resolver: (specifier) => {
            resolved.push(specifier)
            if (specifier.startsWith("tree-sitter-rust/")) {
              throw new Error(`Cannot find module '${specifier}'`)
            }
            return `/fake/${specifier}`
          },
          runtimeLoader: async () => runtime,
          extractorLoader: async (language) => {
            extractorLanguages.push(language)
            return createFakeExtractor(pythonStructure)
          },
        },
      )

      //#then
      expect(result.skippedLanguages).toHaveLength(1)
      expect(result.skippedLanguages[0].language).toBe("rust")
      expect(result.skippedLanguages[0].files).toBe(2)
      expect(result.skippedLanguages[0].reason).toContain("tree-sitter-rust/tree-sitter-rust.wasm")
      expect(resolved.filter((specifier) => specifier.startsWith("tree-sitter-rust/"))).toHaveLength(1)
      expect(result.files.map((file) => [file.path, file.ok])).toEqual([
        ["src/lib.rs", false],
        ["src/other.rs", false],
        ["src/app.py", true],
      ])
      expect(result.files[0].analysis.functions).toEqual([])
      expect(result.files[1].analysis.functions).toEqual([])
      expect(result.files[2].analysis).toEqual(pythonStructure)
      expect(extractorLanguages).toEqual(["python"])
      expect(events.loadedWasm).toEqual(["/fake/tree-sitter-python/tree-sitter-python.wasm"])
    })

    test("returns structural analysis routed through the vendored extractor per language", async () => {
      //#given
      const { runtime, events } = createFakeRuntime()
      const resolved: string[] = []
      const extractorLanguages: string[] = []
      const tsStructure = createStructure("tsFn")
      const tsxStructure = createStructure("TsxComponent")
      const structures: Record<string, StructuralAnalysis> = {
        typescript: tsStructure,
        tsx: tsxStructure,
      }

      //#when
      const result = await analyzeFiles(
        [
          { path: "src/app.ts", content: "export function tsFn() {}" },
          { path: "src/View.tsx", content: "export function TsxComponent() {}" },
        ],
        {
          resolver: (specifier) => {
            resolved.push(specifier)
            return `/fake/${specifier}`
          },
          runtimeLoader: async () => runtime,
          extractorLoader: async (language) => {
            extractorLanguages.push(language)
            return createFakeExtractor(structures[language])
          },
        },
      )

      //#then
      expect(result.skippedLanguages).toEqual([])
      expect(result.files.every((file) => file.ok)).toBe(true)
      expect(result.files[0].language).toBe("typescript")
      expect(result.files[0].analysis).toEqual(tsStructure)
      expect(result.files[1].language).toBe("tsx")
      expect(result.files[1].analysis).toEqual(tsxStructure)
      expect(resolved).toEqual([
        "tree-sitter-typescript/tree-sitter-typescript.wasm",
        "tree-sitter-typescript/tree-sitter-tsx.wasm",
      ])
      expect(extractorLanguages).toEqual(["typescript", "tsx"])
      expect(events.initCalls).toBe(1)
      expect(events.deletedTrees).toBe(2)
    })

    test("skips unsupported extensions without resolving a grammar", async () => {
      //#given
      const resolved: string[] = []

      //#when
      const result = await analyzeFiles(
        [{ path: "docs/README.md", content: "# readme" }],
        {
          resolver: (specifier) => {
            resolved.push(specifier)
            return `/fake/${specifier}`
          },
          runtimeLoader: async () => {
            throw new Error("runtime should not load for unsupported files")
          },
          extractorLoader: async () => null,
        },
      )

      //#then
      expect(resolved).toEqual([])
      expect(result.skippedLanguages).toEqual([
        { language: "md", reason: "Unsupported language", files: 1 },
      ])
      expect(result.files).toHaveLength(1)
      expect(result.files[0].path).toBe("docs/README.md")
      expect(result.files[0].language).toBeNull()
      expect(result.files[0].ok).toBe(false)
      expect(result.files[0].analysis.functions).toEqual([])
    })

    test("records a per-file failure when parsing throws and continues with remaining files", async () => {
      //#given
      const { runtime } = createFakeRuntime({
        parse: (content) => {
          if (content.includes("boom")) {
            throw new Error("parse exploded")
          }
          return {
            rootNode: { hasError: false },
            delete: () => {},
          }
        },
      })
      const structure = createStructure("safeFn")

      //#when
      const result = await analyzeFiles(
        [
          { path: "src/bad.ts", content: "boom" },
          { path: "src/good.ts", content: "export function safeFn() {}" },
        ],
        {
          resolver: (specifier) => `/fake/${specifier}`,
          runtimeLoader: async () => runtime,
          extractorLoader: async () => createFakeExtractor(structure),
        },
      )

      //#then
      expect(result.files.map((file) => [file.path, file.ok])).toEqual([
        ["src/bad.ts", false],
        ["src/good.ts", true],
      ])
      expect(result.files[0].error).toContain("parse exploded")
      expect(result.files[1].analysis).toEqual(structure)
    })

    test("treats a null parse result as a per-file failure instead of empty success", async () => {
      //#given
      const { runtime } = createFakeRuntime({
        parse: (content) =>
          content.includes("unparseable") ? null : { rootNode: { hasError: false }, delete: () => {} },
      })
      const structure = createStructure("parsedFn")

      //#when
      const result = await analyzeFiles(
        [
          { path: "src/broken.ts", content: "unparseable" },
          { path: "src/fine.ts", content: "export function parsedFn() {}" },
        ],
        {
          resolver: (specifier) => `/fake/${specifier}`,
          runtimeLoader: async () => runtime,
          extractorLoader: async () => createFakeExtractor(structure),
        },
      )

      //#then
      expect(result.files.map((file) => [file.path, file.ok])).toEqual([
        ["src/broken.ts", false],
        ["src/fine.ts", true],
      ])
      expect(result.files[0].error).toContain("no syntax tree")
      expect(result.files[0].analysis).toEqual({ functions: [], classes: [], imports: [], exports: [] })
      expect(result.files[1].analysis).toEqual(structure)
    })
  })
})
