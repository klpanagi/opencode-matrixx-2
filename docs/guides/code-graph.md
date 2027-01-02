# Code graph

> **Audience:** User

A native code knowledge graph, built with tree-sitter and searched with BM25 keyword ranking. Set `code_graph.enabled: true` in `matrixx.jsonc` to register the `code_graph` tool; the feature is off by default and nothing is indexed until you (or an agent) call `code_graph` with `action: "index"`.

What it is and what it is not:

| It is | It is not |
|------|-----------|
| A deterministic parse of your workspace into nodes (functions, classes, files) and edges | Not an LLM analysis; the graph is produced by tree-sitter parsers, not a model |
| A BM25 keyword search over the persisted graph | Not semantic or embedding search; a hit ranks on term overlap, not meaning |
| Stored as one JSON file you can inspect, relocate, or commit | Not a background service; indexing happens only when you call `action: "index"` |

The "commit" part has one caveat: the default output path sits under `.matrixx/`, which Matrixx projects gitignore (see [Output and gitignore](#output-and-gitignore)). To version-control the graph, point `code_graph.output` outside `.matrixx/` and commit it there.

## Quick start

1. Enable the feature in `matrixx.jsonc` (project `.opencode/matrixx.jsonc` or user `~/.config/opencode/matrixx.jsonc`):

   ```jsonc
   {
     // Opt-in: the code_graph tool registers only when enabled resolves to true.
     "code_graph": {
       "enabled": true,
       "languages": ["typescript", "tsx", "javascript", "jsx", "python", "go", "rust", "java"],
       "max_files": 2000,
       "output": ".matrixx/code-graph/knowledge-graph.json"
     }
   }
   ```

   Every key, `enabled` included, is optional with a default: `enabled` defaults to `false` (the tool stays off until you set it), `languages` defaults to all shipped languages, `max_files` defaults to 2000, and `output` defaults to `.matrixx/code-graph/knowledge-graph.json` relative to the project root. Restrict `languages` to index only a subset.

2. Restart OpenCode so the tool registers.

3. Index, then search:

   ```
   code_graph({ action: "index" })
   code_graph({ action: "search", query: "RateLimiter", limit: 10 })
   ```

4. Verify:

   ```bash
   test -f .matrixx/code-graph/knowledge-graph.json && echo "graph written"
   ```

Because the tool is opt-in, verify it is registered with `enabled: true` set; without the key (or with `enabled: false`) the tool never appears. You can still remove it explicitly with `"disabled_tools": ["code_graph"]`.

## Tool actions

The `code_graph` tool takes one action plus optional arguments:

| Action | Required args | Optional args | What it does |
|--------|---------------|---------------|--------------|
| `index` | - | - | Parses the workspace and (re)builds the graph file. Reports files indexed/skipped, node and edge counts, languages, and warnings. Re-run it whenever the code changed; searching never auto-indexes. |
| `search` | `query` | `limit` (default 10, max 25), `path` | BM25-ranked hits over the persisted graph. Each hit returns `nodeId`, `nodeType`, `name`, `filePath`, `lineRange`, `score`, and a short `snippet`. |
| `status` | - | - | Reports whether the graph exists at the configured path and its node/file counts. |

Runnable examples:

```
# Build or refresh the graph (never happens automatically)
code_graph({ action: "index" })
# Keyword search; query is required for search
code_graph({ action: "search", query: "storage atomic write" })
# Filter hits to a file or directory prefix
code_graph({ action: "search", query: "hook", path: "src/hooks/" })
# Fewer or more hits
code_graph({ action: "search", query: "session", limit: 5 })
# Is there a graph on disk, and how big is it?
code_graph({ action: "status" })
```

Error handling is explicit: each failure returns `ok: false` with a machine-readable `code`.

| Action | Codes | When |
|--------|-------|------|
| `index` | `NO_FILES` | Nothing indexable under the workspace root: the root is unreadable, no matching files exist, or every file failed to read |
| `index` | `OUTPUT_PATH_INVALID` | The configured `output` path is empty, absolute, not resolvable relative to the project root, lacks a `.json` extension, targets a reserved `.git` segment (case-insensitive), exceeds the graph size cap, or points outside `.matrixx/code-graph/` to an existing file that is not a valid stored code-graph document |
| `search`, `status` | `OUTPUT_PATH_INVALID` | The configured `output` path is invalid for the same reasons, so the persisted graph cannot be addressed |
| `index` | `INDEX_FAILED` | Parsing, analysis, or persisting the graph failed |
| `search` | `QUERY_REQUIRED` | `action: "search"` called with an empty `query` |
| `search`, `status` | `GRAPH_MISSING` | No graph file exists at the configured `output` path yet |
| `search`, `status` | `GRAPH_CORRUPT` | The graph file exists but is unreadable, malformed, fails stored-graph schema validation, or exceeds the size cap |
| Tool layer | `VALIDATION` | Arguments failed schema validation |
| Tool layer | `ENGINE_FAILED` | An unexpected `search` or `status` failure the engine did not classify; unexpected `index` failures surface as `INDEX_FAILED` at this layer too |

## Output and gitignore

The graph persists at `.matrixx/code-graph/knowledge-graph.json` by default. It is plain JSON with a schema version, the timestamp of the index run, per-file summaries, and the node and edge lists. Change the location with `code_graph.output` if your project does not use `.matrixx/`.

The tool checks the path before it writes. `output` must be a relative path inside the project root whose name ends in `.json` (case-insensitive); an absolute path, a path that escapes the project root, a missing extension, a different extension, or a `.git` directory segment (matched case-insensitively) fails the run with `OUTPUT_PATH_INVALID` and nothing is written.

Overwrite rules protect whatever the target already holds. Writing under `.matrixx/code-graph/` is always allowed. Elsewhere, including other `.matrixx/` paths such as `.matrixx/tasks/`, `index` writes only when the target does not exist yet or already holds a valid stored code-graph document; pointing `output` at any other existing file, such as a hand-written note or unrelated JSON, is refused with `OUTPUT_PATH_INVALID` and the file's bytes stay untouched. Existing targets larger than 64 MiB (`CODE_GRAPH_MAX_GRAPH_BYTES`) are refused before reading, and stored graphs above that cap are reported as `GRAPH_CORRUPT`.

The default path falls under `.matrixx/`, which Matrixx projects already gitignore, so at the default location the graph stays out of version control. If your project does not ignore `.matrixx/` and you do not want the graph committed, add one line to `.gitignore`:

```
.matrixx/code-graph/
```

To keep the graph in version control instead, point `code_graph.output` outside `.matrixx/` (for example `docs/code-graph.json`) and commit it there. The first `index` run creates the file; later runs may overwrite it because the existing file is then a valid stored graph.

Tool results keep your machine's layout out of the conversation. `graphPath` and `outputPath` are reported as project-relative POSIX paths (for example `.matrixx/code-graph/knowledge-graph.json`), never absolute ones. The persisted document omits the absolute workspace root entirely, and workspace-root prefixes are scrubbed from warnings and error messages before they are shown.

## Shipped languages

The grammars for the eight languages below are regular npm dependencies of the plugin (`tree-sitter-typescript`, `tree-sitter-javascript`, `tree-sitter-python`, `tree-sitter-go`, `tree-sitter-rust`, `tree-sitter-java`, plus the `web-tree-sitter` runtime). They are not bundled into the build output: the build marks them external, and the loader resolves each grammar at runtime with `require.resolve`, so they must exist in the installed package tree, which a normal install provides.

| Language | Extensions |
|----------|------------|
| TypeScript | `.ts`, `.mts`, `.cts` |
| TSX | `.tsx` |
| JavaScript | `.js`, `.mjs`, `.cjs` |
| JSX | `.jsx` |
| Python | `.py`, `.pyi` |
| Go | `.go` |
| Rust | `.rs` |
| Java | `.java` |

Common build and dependency directories (`node_modules`, `dist`, `build`, `coverage`, `.git`, `.matrixx`, `__pycache__`, `.venv`, `.next`) are skipped during file enumeration. A `max_files` cap (default 2000) bounds each run; when the cap truncates the workspace, the index summary reports `truncated: true` so you know the graph is partial.

## Missing grammars and skipped files

Indexing is best-effort per language, not all-or-nothing:

- Files with an unrecognized extension are skipped and counted, not errors.
- If a language's grammar or extractor fails to load (for example a missing or broken dependency), every file of that language is skipped and the reason lands in the index summary's `skippedLanguages` report (`language`, `reason`, `files`). The rest of the workspace still indexes.
- Per-file parse errors are reported in the `filesSkipped` count and warnings; they never abort the run.

After `index`, read the returned summary before trusting the graph: `languages` lists what actually parsed, and `skippedLanguages` lists what did not.

## What is deferred

The MVP is deliberately small. Not in this release:

- No semantic or embedding search: search is BM25 over keyword tokens.
- No LLM-generated summaries: node text comes from the parse.
- No incremental indexing: `index` rebuilds the graph file.
- No cross-repository indexing: one workspace root per graph.
- No additional language grammars beyond the eight listed above.

Do not read more into a hit than keyword ranking provides. When you need meaning-based retrieval, use the knowledge hub guide or your own tooling.

## Attribution

The deterministic graph engine is a vendored subset of [KnowifyLab/Understand-Anything](https://github.com/KnowifyLab/Understand-Anything) (MIT), pinned at commit `c52a8315e7e6df3c56cac6313a3d3dd9cbd7900a`, located at `src/features/code-graph/vendor/`. The full notice, including the MIT license text, lives in [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) at the repository root.

## Related

- [Tools](../reference/tools.md): the full tool catalog and how conditional registration works
- [Configuration](../reference/configuration.md): every `matrixx.jsonc` key, including `code_graph`
- [Knowledge hub](knowledge-hub.md): routing curated documents into context, when the graph is not enough
