<script lang="ts">
  import { ArrowRight, Filter, Lock, ShieldCheck, ShieldOff } from "lucide-svelte"
  import { configStore } from "$lib/store/config-store"
  import { uiStore } from "$lib/store/ui-store"
  import FieldEditor from "$lib/components/config/FieldEditor.svelte"
  import BooleanEditor from "$lib/components/config/BooleanEditor.svelte"

  const CONTEXT_MODE_DEFAULTS = {
    enabled: true,
    enforce: false,
    blocked_tools: ["grep", "glob", "webfetch"],
  }

  const CONTEXT_MODE_TOOLS = [
    { id: "read", label: "read", description: "Read file contents" },
    { id: "grep", label: "grep", description: "Search file contents" },
    { id: "glob", label: "glob", description: "Find files by pattern" },
    { id: "bash", label: "bash", description: "Shell command execution" },
    { id: "shell", label: "shell", description: "Shell command execution" },
    { id: "webfetch", label: "webfetch", description: "Fetch remote content" },
  ] as const

  let config = $state(configStore.getSnapshot())
  configStore.subscribe((v) => (config = v))

  const enabled = $derived(config.context_mode?.enabled ?? CONTEXT_MODE_DEFAULTS.enabled)
  const enforce = $derived(config.context_mode?.enforce ?? CONTEXT_MODE_DEFAULTS.enforce)
  const blocked = $derived(
    config.context_mode?.blocked_tools ?? CONTEXT_MODE_DEFAULTS.blocked_tools,
  )
  const gatedCount = $derived(blocked.length)

  function patchContextMode(patch: {
    enabled?: boolean
    enforce?: boolean
    blocked_tools?: string[]
  }) {
    configStore.updateConfig((c) => ({
      ...c,
      context_mode: {
        ...CONTEXT_MODE_DEFAULTS,
        ...c.context_mode,
        ...patch,
      },
    }))
  }

  function toggleBlockedTool(tool: string, checked: boolean) {
    patchContextMode({
      blocked_tools: checked
        ? [...new Set([...blocked, tool])]
        : blocked.filter((t) => t !== tool),
    })
  }
</script>

<div class="section">
  <header class="section-head">
    <div>
      <h2>Context Mode</h2>
      <p>Route retrieval tools through context-mode before they run.</p>
    </div>
    <div class="status-wrap">
      {#if enabled}
        <span class="status status--on">
          <ShieldCheck size={14} aria-hidden="true" />
          {enforce ? "Active · enforcing" : "Active · advisory"}
        </span>
      {:else}
        <span class="status status--off">
          <ShieldOff size={14} aria-hidden="true" />
          Disabled
        </span>
      {/if}
    </div>
  </header>

  <div class="explain">
    <div class="explain-icon"><Filter size={18} aria-hidden="true" /></div>
    <div class="explain-body">
      <p>
        context-mode gates file-retrieval tools so large reads and searches are
        served through its index instead of raw dumps. List the tools below;
        <strong>enforce</strong> turns the list into a hard block, otherwise the
        agent is only advised to use context-mode.
      </p>
      <p class="related">
        Looking for pruning of conversation context?
        <button class="link-btn" type="button" onclick={() => uiStore.navigate("dcp")}>
          Open DCP <ArrowRight size={13} aria-hidden="true" />
        </button>
      </p>
    </div>
  </div>

  <div class="summary">
    <span><strong>{gatedCount}</strong> of {CONTEXT_MODE_TOOLS.length} retrieval tools gated</span>
    <span class="summary-sep" aria-hidden="true">·</span>
    <span>{enforce ? "Hard block enabled" : "Advisory only"}</span>
  </div>

  <FieldEditor label="Enabled" description="Gate the tools listed below through context-mode">
    <BooleanEditor
      value={enabled}
      onChange={(v) => patchContextMode({ enabled: v })}
      label="Enable context mode"
    />
  </FieldEditor>

  <FieldEditor
    label="Enforce"
    description="Hard-block listed tools instead of only advising the agent"
    advanced
  >
    <BooleanEditor
      value={enforce}
      onChange={(v) => patchContextMode({ enforce: v })}
      label="Enforce context mode"
    />
  </FieldEditor>

  <FieldEditor
    label="Blocked tools"
    description="Schema-restricted list. Select every tool that must go through context-mode."
  >
    <div class="tool-list" role="group" aria-label="Blocked tools">
      {#each CONTEXT_MODE_TOOLS as tool}
        <label class="tool-row">
          <input
            type="checkbox"
            checked={blocked.includes(tool.id)}
            onchange={(e) => toggleBlockedTool(tool.id, e.currentTarget.checked)}
          />
          <span class="tool-text">
            <span class="tool-name">{tool.label}</span>
            <span class="tool-desc">{tool.description}</span>
          </span>
          {#if enforce && blocked.includes(tool.id)}
            <span class="tool-lock" title="Hard-blocked">
              <Lock size={13} aria-hidden="true" />
            </span>
          {/if}
        </label>
      {/each}
    </div>
  </FieldEditor>

  <p class="footnote">
    Changes are applied to the in-memory config and written on Save, exactly like
    every other section.
  </p>
</div>

<style>
  .section {
    max-width: 52rem;
  }
  .section-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
    flex-wrap: wrap;
  }
  .section-head h2 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text);
  }
  .section-head p {
    margin: 0.2rem 0 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }
  .status-wrap {
    display: flex;
    align-items: center;
  }
  .status {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.25rem 0.6rem;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .status--on {
    background: var(--success-soft);
    color: var(--success);
  }
  .status--off {
    background: var(--bg-subtle);
    color: var(--text-muted);
    border: 1px solid var(--border);
  }
  .explain {
    display: flex;
    gap: 0.75rem;
    padding: 0.85rem 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    margin-bottom: 0.75rem;
  }
  .explain-icon {
    width: 2.25rem;
    height: 2.25rem;
    border-radius: var(--radius-md);
    display: grid;
    place-items: center;
    background: var(--accent-soft);
    color: var(--primary);
    flex-shrink: 0;
  }
  .explain-body p {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.55;
  }
  .explain-body .related {
    margin-top: 0.4rem;
    color: var(--text-muted);
    font-size: 0.75rem;
  }
  .link-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0;
    border: none;
    background: none;
    color: var(--primary);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .link-btn:hover {
    text-decoration: underline;
  }
  .summary {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius-md);
    background: var(--bg-subtle);
    border: 1px solid var(--border);
    font-size: 0.75rem;
    color: var(--text-secondary);
    margin-bottom: 0.75rem;
  }
  .summary strong {
    color: var(--text);
  }
  .summary-sep {
    color: var(--text-muted);
  }
  .tool-list {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }
  .tool-row {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    cursor: pointer;
  }
  .tool-row:hover {
    background: var(--hover);
  }
  .tool-row input {
    accent-color: var(--primary);
  }
  .tool-text {
    display: flex;
    flex-direction: column;
    gap: 0.05rem;
    flex: 1;
  }
  .tool-name {
    font-family: ui-monospace, monospace;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text);
  }
  .tool-desc {
    font-size: 0.6875rem;
    color: var(--text-muted);
  }
  .tool-lock {
    display: inline-flex;
    color: var(--warning);
  }
  .footnote {
    margin: 0.5rem 0 0;
    font-size: 0.6875rem;
    color: var(--text-muted);
  }
</style>
