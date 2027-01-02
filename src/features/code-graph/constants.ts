import type { CodeGraphLanguage } from "./types"

export const CODE_GRAPH_DEFAULT_OUTPUT_PATH = ".matrixx/code-graph/knowledge-graph.json"
export const CODE_GRAPH_DEFAULT_SEARCH_LIMIT = 10
export const CODE_GRAPH_MAX_SEARCH_LIMIT = 25
export const CODE_GRAPH_DEFAULT_MAX_FILES = 2000
export const CODE_GRAPH_MAX_FILE_BYTES = 2 * 1024 * 1024
export const CODE_GRAPH_MAX_WARNINGS = 20
export const CODE_GRAPH_SCHEMA_VERSION = 1

export interface ShippedGrammar {
  grammarPackage: string
  wasmFile: string
}

export const SHIPPED_GRAMMARS: Record<CodeGraphLanguage, ShippedGrammar> = {
  typescript: { grammarPackage: "tree-sitter-typescript", wasmFile: "tree-sitter-typescript.wasm" },
  tsx: { grammarPackage: "tree-sitter-typescript", wasmFile: "tree-sitter-tsx.wasm" },
  javascript: { grammarPackage: "tree-sitter-javascript", wasmFile: "tree-sitter-javascript.wasm" },
  jsx: { grammarPackage: "tree-sitter-javascript", wasmFile: "tree-sitter-javascript.wasm" },
  python: { grammarPackage: "tree-sitter-python", wasmFile: "tree-sitter-python.wasm" },
  go: { grammarPackage: "tree-sitter-go", wasmFile: "tree-sitter-go.wasm" },
  rust: { grammarPackage: "tree-sitter-rust", wasmFile: "tree-sitter-rust.wasm" },
  java: { grammarPackage: "tree-sitter-java", wasmFile: "tree-sitter-java.wasm" },
}

export const CODE_GRAPH_LANGUAGE_EXTENSIONS: Record<string, CodeGraphLanguage> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  py: "python",
  pyi: "python",
  go: "go",
  rs: "rust",
  java: "java",
}

export const CODE_GRAPH_SKIP_DIRS = [
  "node_modules",
  ".git",
  ".matrixx",
  "dist",
  "build",
  "coverage",
  ".next",
  ".venv",
  "__pycache__",
] as const

export const CODE_GRAPH_MAX_GRAPH_BYTES = 64 * 1024 * 1024
