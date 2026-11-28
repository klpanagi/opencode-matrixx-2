# MCPs Reference

> **Audience:** User

Matrixx ships one built-in MCP server: `context7` for library documentation lookups. The composer is `createBuiltinMcps()` in `src/mcps/index.ts`, and canonical tool names live in `src/mcps/tool-names.ts`.

Document conversion is no longer an MCP. The `document_reader` server was retired and replaced by the native `document_to_markdown` tool; see [Retired: document_reader](#retired-document_reader) and [Tools](tools.md#documenttomarkdown).

Beyond `context7`, web search and GitHub code search are covered by native tools, not MCPs. The old websearch MCP (Exa AI / Tavily) was removed and replaced by the native `websearch` tool. `github_search` is likewise a native tool that shells out to local `gh`, `git`, and `rg`. `context7` is the only MCP Matrixx registers itself.

## The two-tier MCP system

| Tier | What it holds | Where it comes from |
|---|---|---|
| 1. Built-in | `context7` | Shipped with Matrixx in `src/mcps/` |
| 2. User-configured | Anything else you run, for example a Playwright MCP for browser automation | Your OpenCode and plugin configuration |

During config load, Matrixx merges the built-in entries with MCPs from Claude-Code-style and plugin configuration. The merge happens in phase 5 of the config pipeline (`applyMcpConfig`, in `src/plugin/handlers/mcp-config-handler.ts`). Tier-1 entries you disable are simply absent from the merge result; they do not error.

Composition is pure: Matrixx spawns no process and makes no network call while deciding entries.

## Tool naming

MCP tool names follow a single convention: `${namespace}_${normalizedName}`, with exactly one underscore between the server namespace and the tool name. The names are pinned in `BUILTIN_MCP_TOOL_NAMES` in `src/mcps/tool-names.ts` so prompts, guards, skills, and tests cannot drift back to stale variants.

| Canonical name | Server |
|---|---|
| `context7_resolve-library-id` | `context7` |
| `context7_query-docs` | `context7` |

A server name is validated against `McpNameSchema` (`src/mcps/types.ts`). `disabled_mcps` also accepts free-form names, so you can disable tier-2 servers you configured yourself.

## Server entry shape

`context7` registers a remote entry. This is the actual entry, straight from `src/mcps/context7.ts`:

```jsonc
{
  "type": "remote",
  "url": "https://mcp.context7.com/mcp",
  "enabled": true,
  "oauth": false
}
```

When `CONTEXT7_API_KEY` is set, the entry also carries `headers: { "Authorization": "Bearer <key>" }`.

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

## Retired: document_reader

The `document_reader` MCP (Microsoft MarkItDown as a local stdio server, tool `document_reader_convert_to_markdown`) is retired. It is not registered at any config value, and `disabled_mcps` entries naming it do nothing.

Its replacement is the native `document_to_markdown` tool. It converts a local document to Markdown, accepts filesystem paths only (workspace-relative or absolute), and is controlled by `tool_gating.documents`. See [Tools](tools.md#documenttomarkdown) for arguments, caps, and the security contract.

The `security.document_reader` config slice is still parsed for backward compatibility but has no effect and is deprecated. Setting `security.document_reader.enabled: true` produces a startup notice that asks you to remove the block. You do not need to enable anything to convert documents; the native tool registers on its own when the project has a supported document file and `uvx` is installed.

## Choosing a lookup tool

| You want to... | Use |
|---|---|
| Current framework or library API docs | `context7_resolve-library-id` then `context7_query-docs` |
| Read a local PDF, DOCX, XLSX, PPTX, or EPUB | native `document_to_markdown` tool (no MCP involved) |
| General web search | native `websearch` tool (no MCP involved) |
| Find code or usage examples on GitHub | native `github_search` tool (no MCP involved) |

`context7` covers library docs lookups. Document, web, and GitHub lookups are native tools that need no server process.

## Startup notices

Matrixx reports MCP composition problems without crashing the session:

| Notice | Meaning |
|---|---|
| Startup notice after `security.document_reader.enabled: true` | The block is deprecated and ignored. The notice asks you to remove it; document conversion moved to the native `document_to_markdown` tool |

## Verification

Run the doctor to check MCP prerequisites:

```bash
bunx opencode-matrixx-v2 doctor
```

To confirm which tools a session actually has, look at the tool list in the OpenCode session:

- With `context7` enabled you should see `context7_resolve-library-id` and `context7_query-docs`.
- `document_to_markdown` is a native tool, not an MCP. It registers when a supported document extension exists under the project directory and `uvx` is on PATH, or always when `tool_gating.documents` is `true`.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `context7_*` tools absent | Server disabled in `disabled_mcps` | Remove `"context7"` from the list |
| context7 calls fail with auth errors | Expired or wrong `CONTEXT7_API_KEY` | Re-export the variable and restart OpenCode |
| `document_to_markdown` missing | Gated off: no supported document file under the project, or `uvx` missing | Add a document to the project, install `uvx`, or set `tool_gating.documents: true` |
| `document_to_markdown` present but calls fail with "no converter backend available" | `uvx` missing at call time | Install `uvx`; see [External dependencies](../getting-started/external-dependencies.md) |
| First conversion is very slow | First call downloads the pinned wheel set (~100 MB) from PyPI | Needs network once; later calls reuse the uv cache |

## Source map

| File | Role |
|---|---|
| `src/mcps/index.ts` | `createBuiltinMcps()` composer |
| `src/mcps/context7.ts` | Remote entry for context7 |
| `src/mcps/mcp.transform.ts` | Pure entry builder plus V2 MCP transform registration |
| `src/mcps/tool-names.ts` | Canonical tool names, single source of truth |
| `src/mcps/types.ts` | `McpNameSchema` |
| `src/mcps/context7-health.ts` | Missing-API-key health notice |
| `src/mcps/mcp-startup-notice.ts` | One-time startup notices |

## Related

- [Configuration](configuration.md): `disabled_mcps` and the deprecated `security.document_reader` slice
- [Tools](tools.md): the native `document_to_markdown` tool that replaced the MCP
- [CLI](../guides/cli.md): `matrixx doctor` checks and flags
- [External dependencies](../getting-started/external-dependencies.md): installing `uv`/`uvx` for `document_to_markdown`
- [Agents](agents.md): how agents reference MCP-backed skills such as `document-reader`
