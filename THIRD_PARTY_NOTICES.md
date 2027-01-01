# Third-Party Notices

## Vendored Source Code

### KnowifyLab/Understand-Anything

- Repository: https://github.com/KnowifyLab/Understand-Anything
- Commit: `c52a8315e7e6df3c56cac6313a3d3dd9cbd7900a`
- License: MIT
- Vendored location: `src/features/code-graph/vendor/`
- Scope: 34-file deterministic code-graph subset (ignore filtering, TypeScript/
  JavaScript, Python, Go, Rust, and Java language configs and extractors,
  tree-sitter analysis, graph building, and BM25 search). Four files were
  rewritten to trim unshipped languages and optional Vue SFC support.

```text
MIT License

Copyright (c) 2026 Yuxiang Lin
Copyright (c) 2026 Infinite Universe, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Runtime Dependencies Added

| Package | Version | License |
|---|---|---|
| `ignore` | 7.0.5 | MIT |
| `minisearch` | 7.2.0 | MIT |
| `tree-sitter-go` | 0.25.0 | MIT |
| `tree-sitter-java` | 0.23.5 | MIT |
| `tree-sitter-javascript` | 0.25.0 | MIT |
| `tree-sitter-python` | 0.25.0 | MIT |
| `tree-sitter-rust` | 0.24.0 | MIT |
| `tree-sitter-typescript` | 0.23.2 | MIT |
| `typescript` | 5.9.3 | Apache-2.0 |
| `web-tree-sitter` | 0.26.6 | MIT |

`zod` 4.6.6 (MIT) is already a runtime dependency of Matrixx and is used by the
vendored schemas; it was not newly added.
