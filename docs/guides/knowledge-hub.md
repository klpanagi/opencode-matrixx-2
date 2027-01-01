# Knowledge Hub

> **Audience:** User

External knowledge-base routing with a best-effort write guard. Declare one or more hubs in `matrixx.jsonc` under the `knowledge` key; agents consult the hub's router index before answering domain questions and read single files on demand, never bulk-read the corpus. No source changes are required, and nothing under your knowledge directory is modified.

Three moving parts:

| Part | What it does | Where it lives |
|------|--------------|----------------|
| Router index | `_index.md` routing table the agent consults first | Your knowledge directory |
| Injector + nudge | Injects the router into session context once; nudges web-first agents back to the hub | `knowledge-hub-injector`, `knowledge-hub-search-nudge` hooks |
| Write guard | Denies writes inside hub roots; a confirm flow allows user-approved exceptions | `knowledge-hub-guard` hook + `knowledge_hub_confirm` tool |

## Quick start (zero-code)

1. Create a router index at `<your-knowledge-dir>/_index.md` with a `## Reference Documents` section:

   ```markdown
   ## Reference Documents

   | File | Content | When to consult |
   |------|---------|-----------------|
   | api/design.md | API design conventions | Any API or schema task |
   | ops/runbooks.md | Deployment runbooks | Release and incident tasks |
   ```

2. Point agents at it by adding one line to `AGENTS.md` (or project instructions):

   ```markdown
   Consult <your-knowledge-dir>/_index.md as router before answering domain questions; read single files on demand, never bulk.
   ```

3. Optionally link the KB into the repo root for shorter paths (link only, never copy):

   ```bash
   ln -s <your-knowledge-dir> ./knowledge-hub
   ```

   The pointer becomes `knowledge-hub/_index.md`; the canonical path stays `<your-knowledge-dir>/_index.md`.

4. Verify:

   ```bash
   ls <your-knowledge-dir>/_index.md
   git status --porcelain src/   # empty: no source files changed
   ```

Rules for the router-only discipline:

- Check `_index.md` first; open only the rows whose `When to consult` column matches the task.
- The KB is read-only by default: no modification, no commits to KB files. The guard enforces this best-effort (see the guard section); paths matching a hub's `exclude` list stay writable.
- Frontmatter is optional; no metadata changes are required.
- `_index.md` may reference secret-bearing files by filename only. Never print or commit their contents.

## Configuration

Declare hubs in `matrixx.jsonc` (project `.opencode/matrixx.jsonc` or user `~/.config/opencode/matrixx.jsonc`):

```jsonc
{
  // ...
  "knowledge": {
    "hubs": [
      {
        "name": "kb",
        "path": "<your-knowledge-dir>",
        "index": "_index.md",
        "scope": "global",
        "mode": "router-only"
      },
      {
        "name": "project-kb",
        "path": "./docs/kb",
        "index": "_index.md",
        "scope": "project",
        "mode": "pinned",
        "pinnedFiles": ["glossary.md"],
        "exclude": ["scratch/**"]
      }
    ]
  }
}
```

| Field | Required | Default | Meaning |
|---|---|---|---|
| `name` | yes | none | Hub handle; appears in the injected payload tags (`knowledge-hub name=...`, `knowledge-hub-pin name=...`) |
| `path` | yes | none | Hub root. `~`/`~/` expand to home, `$VAR`/`${VAR}` expand from env, relative paths resolve against the project dir. A path referencing an unset env variable is skipped with one warning |
| `index` | no | `_index.md` | Router file injected by the native `context` session hook, truncated to 6000 tokens per hub |
| `scope` | no | `global` | `global` (shared KB) or `project` (repo-local) |
| `mode` | no | `router-only` | `router-only` injects the index only; `pinned` additionally injects configured pinned files |
| `exclude` | no | `[]` | Extra picomatch patterns merged over the defaults (`*.docx`, `*.pptx`, `*.zip`, `node_modules/**`). This is a write allowlist: matched paths stay writable |
| `pinnedFiles` | no | `[]` | Hub-relative (or absolute) files injected only when `mode` is `pinned` and the list is non-empty |

The defaults no longer cover dotfiles, so hidden files are guarded like everything else.

## How delivery works

Injection is native and event-driven. `knowledge-hub-injector` registers on the `context` session hook and, once per session, registers the router payload with the shared context collector, so the index lands as a synthetic part before the first reasoning step. No `read` call is required.

The payload is one directive line followed by tagged blocks:

```text
<knowledge-hub name="kb" root="/abs/hub/root" index="/abs/hub/root/_index.md">...</knowledge-hub>
<knowledge-hub-pin name="kb" file="/abs/hub/root/notes.md">...</knowledge-hub-pin>
```

- Each hub contributes a `knowledge-hub` block carrying absolute `root=` and `index=` paths. Files are resolved by absolute path under the hub root on demand; there is no path-alias resolver.
- A hub with a missing index file is skipped (`indexPresent: false`), not dropped: the block re-appears once the index exists.
- Pinned blocks are emitted only when `mode` is `pinned` and `pinnedFiles` is non-empty.
- Blocks are deduped per session. The cache is cleared on `session.compacted` and `session.deleted`, so the router re-injects after compaction or session deletion.
- Budgets: 6000 tokens per hub index, 12000 tokens across all hubs. When the aggregate cap is hit, a single marker line (`[knowledge-hub: aggregate cap reached, remaining hub content omitted]`) is appended. The shared context collector applies its own per-entry and merged delivery caps at consumption time.
- Registration is gated twice: `knowledge-hub-injector` must not appear in `disabled_hooks`, and at least one hub must be configured. The gate counts configured hubs without touching the disk, so an index that appears later still routes.
- An empty `knowledge` config fails open: nothing is registered.

## Search nudge (web-first backstop)

`knowledge-hub-search-nudge` (`tool.execute.before`) warns, never blocks, whenever an agent reaches for `websearch`: it sets `output.message` naming the registered hub(s) with the shared router directive (absolute `root=`-based routing) on one line, under 300 characters and without secrets. It stays silent when no hubs are configured (fail-open) or for unrelated tools. Since OpenCode v2.7 there is no standalone `webfetch` tool: plain web fetches run through Code Mode `fetch()`, which is not a named tool call, so the nudge has nothing to watch on that path. The `context`-hook delivery already puts the router in context; this nudge is the backstop for agents that habitually reach for the web first.

## Write guard

`knowledge-hub-guard` (`tool.execute.before`) is a best-effort write fence. It is explicitly **not a security boundary**. It covers:

- Write-shaped tools: `write`, `edit`, `multiedit`, `ast_grep_replace`, and `lsp_rename`, including the `rename` destination of `edit`.
- Bash, through a small lexer that tracks `cd`, treats in-command variable assignments as prefixes, resolves `>`/`>>` redirection targets, and parses destructive verbs (`rm`, `mv`, `ln`, `tee`, `truncate`, `chmod`, `touch`), destination-only verbs (`cp`, `rsync`), `dd of=`, `find -delete`, `sed -i`, `git -C`, and interpreter one-liners (`sh`, `bash`, `node`, `bun`, `python`, `python3`, `perl` with `-c`/`-e`), nested up to two levels.

Writes inside a hub root are denied unless the target matches the hub `exclude` list (matched paths stay writable). Reads are never blocked, paths outside all hub roots are never blocked, and a missing `knowledge` config fails open (writes allowed, one warning logged).

Named residual bypasses, because the analysis is heuristic and not exhaustive:

- commands that take a shell cwd argument other than `git -C` (for example `tar -C`)
- in-command env assignments that smuggle paths past env expansion
- `eval` or other obfuscation
- `&>` and heredocs
- `find -exec` and `xargs`
- symlink traversal
- unquoted globbing
- non-coreutils binaries that perform writes

## Confirm flow (user-approved writes)

When the guard denies a write, the error names the hub and the blocked path, then instructs the agent:

1. Ask the user via the question tool for confirmation.
2. If the user approves, call `knowledge_hub_confirm` with the path, then retry the blocked write.

The confirm tool refuses a `sessionID` that does not match the active session, a path outside every configured hub root, and a target that does not exist. Approvals are session-scoped, in-memory only, exact-path (a directory approval does not cover its children), and expire after 10 minutes. Without a recorded approval the guard keeps denying. Never bypass the guard without asking the user first.

## Verification

```bash
bun test tests/hooks/knowledge-hub-guard tests/plugin/message-hooks/e2e-injection.test.ts
rg knowledge-hub-injector src/plugin/message-hooks/
ls <your-knowledge-dir>/_index.md
```

Expected: the guard and injection tests pass, the injector is registered under `src/plugin/message-hooks/`, and the index file exists.

## Related
## Guard decision table

What the guard denies, allows, and leaves alone at a glance:

| Action | Guard behavior |
|--------|----------------|
| Read any file (inside or outside a hub) | Allowed, always |
| Write to a path outside every hub root | Allowed |
| Write to a path inside a hub root, not in `exclude` | Denied, confirm flow offered |
| Write to a path matching a hub's `exclude` entry | Allowed (the exclude list is a write allowlist) |
| Write with no `knowledge` config at all | Allowed, one warning logged (fail-open) |
| Approved write via `knowledge_hub_confirm` | Allowed for that exact path, this session, for 10 minutes |

## Gotchas

| Symptom | Cause | Fix |
|---------|-------|-----|
| Router never appears in context | No hub configured, or `knowledge-hub-injector` listed in `disabled_hooks` | Add a hub to `knowledge`, or re-enable the hook |
| Hub silently absent from delivery | `path` references an unset environment variable, or the index file does not exist yet | Set the variable or create the index; a missing index is skipped with `indexPresent: false`, not dropped |
| Index truncated mid-file | 6000-token per-hub budget (or the 12000-token aggregate) hit | Move deep content into leaf files and keep the router rows short |
| Router gone after a compaction | Per-session dedup cache was holding the old payload | Expected: the cache clears on `session.compacted` and `session.deleted`, so the router re-injects |
| Write to a KB file unexpectedly allowed | The path matches the hub's `exclude` list | Remove the pattern from `exclude`, or accept it: the list is the write allowlist by design |
| Confirm tool refuses the path | Path outside every hub root, target does not exist, or the approval expired (10 minutes) | Confirm the path is inside a hub root, then re-ask and re-confirm |

## A second hub example

A repo-local, pinned hub that injects a glossary alongside the router and keeps scratch space writable:

```jsonc
{
  "knowledge": {
    "hubs": [
      {
        "name": "team-handbook",
        "path": "./docs/kb",
        "scope": "project",
        "mode": "pinned",
        "index": "_index.md",
        "pinnedFiles": ["glossary.md"],
        "exclude": ["drafts/**", "notes/tmp-*"]
      }
    ]
  }
}
```

With this config, agents see the `team-handbook` router block plus a `knowledge-hub-pin` block for `glossary.md` before their first reasoning step, and files under `docs/kb/drafts/` stay writable without a confirm round-trip.

## Related

- [Configuration Reference](../reference/configuration.md), the full `knowledge` key in the config schema (`src/config/schema/knowledge.ts`).
- [Tools Reference](../reference/tools.md), `knowledge_hub_confirm` and the write-shaped tools the guard watches.
- Schema: `https://raw.githubusercontent.com/klpanagi/opencode-matrixx-2/dev/assets/matrixx.schema.json`
- Source of truth: `src/features/knowledge-hub/`, `src/config/schema/knowledge.ts`, `src/tools/knowledge-hub-confirm/`.
