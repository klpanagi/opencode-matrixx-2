# MCP KNOWLEDGE BASE

## OVERVIEW

Tier 1 of two-tier MCP system: 1 built-in MCP (remote HTTP).

**Two-Tier System**:
1. **Built-in** (this directory): context7
2. **Plugin-config / user-configured**: MCPs defined in plugin configuration

## STRUCTURE
```
mcps/
├── index.ts           # createBuiltinMcps() factory
├── context7.ts        # Library documentation
├── mcp-startup-notice.ts # One-time MCP startup notice
├── mcp-startup-state.ts  # Startup notice state
├── mcp.transform.ts      # MCP entry assembly
├── mcp-validator.ts      # MCP config validation
├── context7-health.ts  # Context7 missing-API-key health notice
├── tool-names.ts       # Canonical builtin MCP tool names (single source of truth)
└── types.ts           # McpNameSchema
```

## MCP SERVERS

| Name | Transport | Auth | Purpose |
|------|-----------|------|---------|
| context7 | remote HTTP | CONTEXT7_API_KEY (optional) | Library docs lookup |

## RETIRED: document_reader

The `document_reader` MCP (Microsoft MarkItDown over `uvx`, tool
`document_reader_convert_to_markdown`) was retired. Arbitrary URIs chosen by the
model turned the server into an SSRF and local-file-read proxy, and every
session paid an unpinned PyPI resolve.

Document conversion is now the native `document_to_markdown` tool
(`src/tools/document-to-markdown/`): workspace paths only, containment check,
pinned backend, gated by `tool_gating.documents`.

- `security.document_reader.enabled` is parsed but ignored, so old configs keep loading.
- `disabled_mcps: ["document_reader"]` is a no-op.
- A config that still sets the legacy flag gets a one-time startup deprecation notice.

## CONFIG PATTERNS

```typescript
// Remote MCP
export const mcp_name = {
  type: "remote" as const,
  url: "https://...",
  enabled: true,
  oauth: false as const,
  headers?: { ... },
}

// Local stdio MCP (no built-in currently uses this transport)
export const mcp_name = {
  type: "local" as const,
  command: ["uvx", "--from", "package-name", "command"],
  enabled: true,
}
```

## HOW TO ADD

1. Create `src/mcps/my-mcp.ts` with config object
2. Add conditional check in `createBuiltinMcps()` in `index.ts`
3. Add name to `McpNameSchema` in `types.ts`
4. Export the tool names from `tool-names.ts` so agent prompts and permissions can reference them

## NOTES

- **Disable**: Set `disabled_mcps: ["name"]` in config
- `McpNameSchema` lists only `context7`; `AnyMcpNameSchema` still accepts arbitrary strings so user MCPs validate

## NOTES ON REMOVED MCPs

- `websearch` (Exa AI / Tavily) → replaced by the native `websearch` tool
- `document_reader` → replaced by the native `document_to_markdown` tool

context7 is a static config assigned eagerly. The provider mapping is applied
automatically during config load.
