# Vendored Code-Graph Engine Subset

Source: https://github.com/KnowifyLab/Understand-Anything

Commit: `c52a8315e7e6df3c56cac6313a3d3dd9cbd7900a`

License: MIT (see `LICENSE` in this directory)

## Scope

This directory contains a 34-file deterministic subset copied from
`understand-anything-plugin/packages/core/src/` of the upstream repository at
the commit above. The subset covers ignore filtering, language configs and
extractors for TypeScript/JavaScript, Python, Go, Rust, and Java, tree-sitter
structural analysis, graph building, and BM25 search tokenization/search.

Files were vendored with relative import structure preserved. Four files were
rewritten to keep the subset self-contained and free of optional language
dependencies:

- `languages/configs/index.ts` — barrel trimmed to the six shipped configs.
- `plugins/extractors/load-extractors.ts` — loader table trimmed to the five
  shipped extractors, keeping the JavaScript-to-TypeScript alias.
- `plugins/symbol-evidence.ts` — Kotlin symbol evidence branch removed.
- `plugins/tree-sitter-plugin.ts` — Vue SFC helpers and the Vue compiler
  references removed.

Upstream LLM/embedding analyzers, optional language parsers, and `graphology`
Louvain community detection were intentionally not vendored.
