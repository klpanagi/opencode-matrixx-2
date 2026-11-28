# MCPs Reference

> **Audience:** User

Matrixx ships two built-in MCP servers: `context7` for library documentation lookups and `document_reader` for converting documents to Markdown. The composer is `createBuiltinMcps()` in `src/mcps/index.ts`, and canonical tool names live in `src/mcps/tool-names.ts`.

Beyond these two, web search and GitHub code search are covered by native tools, not MCPs. The old websearch MCP (Exa AI / Tavily) was removed and replaced by the native `websearch` tool. `github_search` is likewise a native tool that shells out to local `gh`, `git`, and `rg`. `context7` and `document_reader` are the only MCPs Matrixx registers itself.

## The two-tier MCP system

| Tier | What it holds | Where it comes from |
|---|---|---|
| 1. Built-in | `context7`, `document_reader` | Shipped with Matrixx in `src/mcps/` |
| 2. User-configured | Anything else you run, for example a Playwright MCP for browser automation | Your OpenCode and plugin configuration |

During config load, Matrixx merges the built-in entries with MCPs from Claude-Code-style and plugin configuration. The merge happens in phase 5 of the config pipeline (`applyMcpConfig`, in `src/plugin/handlers/mcp-config-handler.ts`). Tier-1 entries you disable are simply absent from the merge result; they do not error.

Composition is pure: Matrixx spawns no process and makes no network call while deciding entries. Environment capability, such as whether `uvx` exists, is resolved once at the edge and passed in as data, so the same input always produces the same entries.

## Tool naming

MCP tool names follow a single convention: `${namespace}_${normalizedName}`, with exactly one underscore between the server namespace and the tool name. The names are pinned in `BUILTIN_MCP_TOOL_NAMES` in `src/mcps/tool-names.ts` so prompts, guards, skills, and tests cannot drift back to stale variants.

| Canonical name | Server |
|---|---|
| `context7_resolve-library-id` | `context7` |
| `context7_query-docs` | `context7` |
| `document_reader_convert_to_markdown` | `document_reader` |

A server name is one of the two values in `McpNameSchema` (`src/mcps/types.ts`). `disabled_mcps` also accepts free-form names, so you can disable tier-2 servers you configured yourself.

## Server entry shapes

The two servers use the two entry shapes Matrixx recognizes. These are the actual entries, straight from `src/mcps/context7.ts` and `src/mcps/document-reader.ts`.

Remote, what `context7` registers as:

```jsonc
{
  "type": "remote",
  "url": "https://mcp.context7.com/mcp",
  "enabled": true,
  "oauth": false
}
```

Local stdio, what `document_reader` registers as (disabled by default):

```jsonc
{
  "type": "local",
  "command": ["uvx", "--from", "markitdown-mcp", "markitdown-mcp"],
  "enabled": false
}
```

When `CONTEXT7_API_KEY` is set, the context7 entry also carries `headers: { "Authorization": "Bearer <key>" }`.

## context7

The server registers as a remote MCP entry with `oauth: false`. When the `CONTEXT7_API_KEY` environment variable is set, Matrixx attaches an `Authorization: Bearer <key>` header to every call. Without a key the server still works for anonymous lookups, subject to whatever limits the service applies.

The lookup is always a two-step flow: resolve a plain library name to a Context7 ID, then query docs for that ID.

```text
1. context7_resolve-library-id: pass a plain library name, for example "zod"
2. context7_query-docs: pass the resolved library ID plus your question
```

| Tool | What it does |
|---|---|
| `context7_resolve-library-id` | Resolve a library name to a Context7 library ID |
| `context7_query-docs` | Query up-to-date documentation for a resolved library ID |

Both tools are server-defined, so their exact parameters come from the Context7 service, not from Matrixx. Matrixx only pins the names and wires the entry. Use these tools whenever the answer depends on current library behavior: API syntax, configuration, migrations, version differences. Training-data knowledge of a framework is often stale; the docs lookup is not.

A health notice is built in (`src/mcps/context7-health.ts`, constant `CONTEXT7_API_KEY_ENV`): when no API key is present, diagnostics can point out that richer limits come with a key.

### Authentication

Export the variable in the shell that launches OpenCode. Matrixx reads `process.env.CONTEXT7_API_KEY` at the edge when composing the server entry; no `matrixx.jsonc` change is needed.

```bash
export CONTEXT7_API_KEY="your-key-here"
opencode
```

### Disable context7

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",

  "disabled_mcps": ["context7"]
}
```

To turn both built-ins off, leaving only native tools:

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",

  "disabled_mcps": ["context7", "document_reader"]
}
```

## document_reader

`document_reader` runs Microsoft MarkItDown as a local stdio MCP server. The command it spawns is:

```text
uvx --from markitdown-mcp markitdown-mcp
```

It is disabled by default, in both the static entry (`enabled: false` in `src/mcps/document-reader.ts`) and the security schema (`security.document_reader.enabled` defaults to false). When left disabled, Matrixx emits a one-line notice at startup: `document_reader disabled by default; enable via security.document_reader.enabled`.

Two requirements before it works:

1. `uvx` must be on your PATH. If it is missing, the server is omitted and a failure names the install fix: `curl -LsSf https://astral.sh/uv/install.sh | sh`.
2. The `markitdown-mcp` package resolves on first use. Warm the cache manually with `uvx --from markitdown-mcp markitdown-mcp --help` to avoid a slow first call.

If you enable the server while `uvx` is missing, the entry degrades to a disabled stub instead of failing the session:

```jsonc
{
  "type": "local",
  "command": [],
  "enabled": false
}
```

| Tool | What it does |
|---|---|
| `document_reader_convert_to_markdown` | Convert the document at `uri` into Markdown text |

### URI handling

The underlying MarkItDown server accepts several URI forms, but the guard hook narrows what actually goes through:

| URI form | Underlying server | document-reader-guard |
|---|---|---|
| `file:///absolute/path/inside/workspace` | accepted | allowed |
| `file:///absolute/path/outside/workspace` | accepted | blocked |
| `http://` or `https://` | accepted | blocked (SSRF guard) |
| `data:` | accepted | blocked (SSRF guard) |

So the practical contract is: absolute local `file:` URIs pointing inside the workspace, and nothing else.

### The document-reader guard

The `document-reader-guard` hook sits in front of `document_reader_convert_to_markdown` and fails closed. It blocks:

- Any scheme other than `file:`. `http:`, `https:`, and `data:` URIs are rejected as an SSRF guard, even though the underlying server would accept them.
- `file:` URIs whose host resolves to loopback, link-local (`169.254.0.0/16`, the cloud metadata service range), private ranges (`10/8`, `172.16/12`, `192.168/16`), `::1`, or `metadata.google.internal`.
- Paths outside the workspace root. The resolved file must be contained within the worktree Matrixx is running in, checked against the real path so symlinks cannot escape.

When a call is blocked, the error names the reason and shows the fix. The guard also carries usage guidance for agents: delegate the summarization instead of dumping raw output.

### Enable document_reader

```jsonc
{
  "$schema": "https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json",

  "security": {
    "document_reader": {
      "enabled": true
    }
  }
}
```

Then pass absolute `file:` URIs. A typical workflow:

```text
1. Drop the document inside the workspace: docs/specs/auth-flow.pdf
2. document_reader_convert_to_markdown({ "uri": "file:///home/me/project/docs/specs/auth-flow.pdf" })
3. Work from the Markdown output: implement against the spec, summarize, or extract tables
```

## Choosing a lookup tool

| You want to... | Use |
|---|---|
| Current framework or library API docs | `context7_resolve-library-id` then `context7_query-docs` |
| Read a local PDF, DOCX, XLSX, PPTX, or image | `document_reader_convert_to_markdown` |
| General web search | native `websearch` tool (no MCP involved) |
| Find code or usage examples on GitHub | native `github_search` tool (no MCP involved) |

The two MCPs cover document and docs lookups; the native tools cover the open web and GitHub without any server process.

## Startup notices

Matrixx reports MCP composition problems without crashing the session:

| Notice | Meaning |
|---|---|
| `document_reader disabled by default; enable via security.document_reader.enabled` | The server was left off. Informational, not an error |
| `uvx (uv package manager) not found in PATH. Install with: curl -LsSf https://astral.sh/uv/install.sh \| sh` | You enabled `document_reader` but `uvx` is missing, so the entry is registered as a disabled stub until you install it |

## Verification

Run the doctor to check MCP prerequisites:

```bash
bunx opencode-matrixx-v2 doctor
```

The `mcp-prerequisites` check (dependency category) verifies that `uvx` is installed, reports its version, and probes the `markitdown-mcp` cache with a 30-second warm-up call. A fail names the uv install command. A warn means `uvx` resolved but the package did not, and the fix line tells you to warm the cache:

```bash
uvx --from markitdown-mcp markitdown-mcp --help
```

For CI, the same check runs in JSON mode:

```bash
bunx opencode-matrixx-v2 doctor --json > doctor-report.json
```

To confirm which tools a session actually has, look at the tool list in the OpenCode session:

- With `context7` enabled you should see `context7_resolve-library-id` and `context7_query-docs`.
- With `document_reader` enabled, `uvx` installed, and `security.document_reader.enabled: true`, you should also see `document_reader_convert_to_markdown`.

If `document_reader` is missing while everything else works, re-check the three gates in order: not disabled via `disabled_mcps`, `security.document_reader.enabled: true`, and `uvx` on PATH.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `context7_*` tools absent | Server disabled in `disabled_mcps` | Remove `"context7"` from the list |
| context7 calls fail with auth errors | Expired or wrong `CONTEXT7_API_KEY` | Re-export the variable and restart OpenCode |
| `document_reader` missing entirely | One of the three gates above | Work through them in order |
| Tool present but calls blocked | Guard rejected the URI | Use an absolute `file:` URI inside the workspace |
| First conversion is very slow | Cold `uvx` cache | Warm it once with the `--help` call above |

## Source map

| File | Role |
|---|---|
| `src/mcps/index.ts` | `createBuiltinMcps()` composer |
| `src/mcps/context7.ts` | Remote entry for context7 |
| `src/mcps/document-reader.ts` | Local entry for document_reader |
| `src/mcps/mcp.transform.ts` | Pure entry builder plus V2 MCP transform registration |
| `src/mcps/tool-names.ts` | Canonical tool names, single source of truth |
| `src/mcps/types.ts` | `McpNameSchema` |
| `src/mcps/context7-health.ts` | Missing-API-key health notice |
| `src/mcps/mcp-startup-notice.ts` | One-time startup notices |

## Related

- [Configuration](configuration.md): `disabled_mcps` and the `security.document_reader` slice in full
- [CLI](../guides/cli.md): `matrixx doctor` checks and flags
- [External dependencies](../getting-started/external-dependencies.md): installing `uvx`/`uv` and warming the markitdown cache
- [Agents](agents.md): how agents reference MCP-backed skills such as `document-reader`
