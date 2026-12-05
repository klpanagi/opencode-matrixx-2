<script lang="ts">
  import { ChevronDown, RotateCcw, Search } from "lucide-svelte"
  import { configStore } from "$lib/store/config-store"
  import { AGENT_NAMES } from "$lib/config/validator"
  import type { AgentOverrideConfig } from "$lib/types"
  import FieldEditor from "$lib/components/config/FieldEditor.svelte"
  import StringEditor from "$lib/components/config/StringEditor.svelte"
  import BooleanEditor from "$lib/components/config/BooleanEditor.svelte"
  import EnumEditor from "$lib/components/config/EnumEditor.svelte"
  import NumberEditor from "$lib/components/config/NumberEditor.svelte"
  import ArrayEditor from "$lib/components/config/ArrayEditor.svelte"
  import PermissionsEditor from "$lib/components/config/PermissionsEditor.svelte"
  import FallbackChainEditor from "$lib/components/config/FallbackChainEditor.svelte"

  let config = $state(configStore.getSnapshot())
  configStore.subscribe((v) => (config = v))

  let expanded = $state<Set<string>>(new Set())
  let searchQuery = $state("")

  const MODE_OPTIONS = [
    { value: "subagent", label: "Subagent" },
    { value: "primary", label: "Primary" },
    { value: "all", label: "All" },
  ]

  let filteredAgents = $derived(
    AGENT_NAMES.filter(
      (a) => !searchQuery.trim() || a.toLowerCase().includes(searchQuery.trim().toLowerCase()),
    ),
  )

  function toggle(name: string) {
    const next = new Set(expanded)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    expanded = next
  }

  function getAgentConfig(name: string): AgentOverrideConfig {
    return config.agents?.[name] ?? {}
  }

  function updateAgent(name: string, patch: Partial<AgentOverrideConfig>) {
    configStore.updateConfig((c) => {
      const current = { ...(c.agents?.[name] ?? {}) }
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) delete current[key as keyof AgentOverrideConfig]
        else (current as Record<string, unknown>)[key] = value
      }
      const agents = { ...(c.agents ?? {}) }
      if (Object.keys(current).length === 0) delete agents[name]
      else agents[name] = current
      return { ...c, agents: Object.keys(agents).length > 0 ? agents : undefined }
    })
  }

  function clearAgent(name: string) {
    configStore.updateConfig((c) => {
      const next = { ...(c.agents ?? {}) }
      delete next[name]
      return { ...c, agents: next }
    })
  }

  function overrideCount(agent: AgentOverrideConfig): number {
    return Object.values(agent).filter((v) => v !== undefined).length
  }
</script>

<div class="section">
  <header class="section-head">
    <div>
      <h2>Agents</h2>
      <p>Per-agent overrides. Unset fields inherit from the agent's category.</p>
    </div>
    <div class="search-bar">
      <Search size={14} aria-hidden="true" />
      <input
        type="search"
        bind:value={searchQuery}
        class="search-input"
        placeholder="Filter agents…"
        aria-label="Filter agents"
      />
      <span class="search-count">{filteredAgents.length}</span>
    </div>
  </header>

  <div class="agent-list">
    {#each filteredAgents as name}
      {@const agent = getAgentConfig(name)}
      {@const isExpanded = expanded.has(name)}
      {@const count = overrideCount(agent)}
      <div class="agent-card">
        <button class="agent-header" type="button" onclick={() => toggle(name)} aria-expanded={isExpanded}>
          <span class="chevron" class:chevron--open={isExpanded}><ChevronDown size={15} aria-hidden="true" /></span>
          <span class="agent-name">{name}</span>
          {#if agent.model}<span class="tag tag--model">{agent.model}</span>{/if}
          {#if count > 0}<span class="tag">{count} override{count === 1 ? "" : "s"}</span>{/if}
          {#if agent.disabled}<span class="tag tag--danger">Disabled</span>{/if}
        </button>
        {#if isExpanded}
          <div class="agent-body">
            <div class="body-toolbar">
              <span class="body-hint">Edits apply to the “{name}” agent only.</span>
              {#if count > 0}
                <button class="clear-btn" type="button" onclick={() => clearAgent(name)}>
                  <RotateCcw size={13} aria-hidden="true" /> Clear overrides
                </button>
              {/if}
            </div>

            <div class="two-col">
              <FieldEditor label="Model" description="provider/model (deprecated: prefer category)">
                <StringEditor value={agent.model ?? ""} onChange={(v) => updateAgent(name, { model: v || undefined })} label="Model" placeholder="provider/model" monospace />
              </FieldEditor>
              <FieldEditor label="Variant" description="Provider-specific model variant">
                <StringEditor value={agent.variant ?? ""} onChange={(v) => updateAgent(name, { variant: v || undefined })} label="Variant" placeholder="e.g. high" monospace />
              </FieldEditor>
            </div>

            <FieldEditor label="Category" description="Inherit model and behaviour from a category">
              <StringEditor value={agent.category ?? ""} onChange={(v) => updateAgent(name, { category: v || undefined })} label="Category" placeholder="construct" monospace />
            </FieldEditor>

            <FieldEditor label="Skills" description="Skill names injected into the agent prompt">
              <ArrayEditor value={agent.skills ?? []} onChange={(v) => updateAgent(name, { skills: v.length > 0 ? v : undefined })} label="Skills" placeholder="Skill name…" />
            </FieldEditor>

            <FieldEditor label="Description" description="Shown in agent listings">
              <StringEditor value={agent.description ?? ""} onChange={(v) => updateAgent(name, { description: v || undefined })} label="Description" multiline />
            </FieldEditor>

            <div class="two-col">
              <FieldEditor label="Mode" description="How the agent can be invoked">
                <EnumEditor value={agent.mode ?? ""} options={MODE_OPTIONS} onChange={(v) => updateAgent(name, { mode: (v || undefined) as AgentOverrideConfig["mode"] })} label="Mode" placeholder="Default" />
              </FieldEditor>
              <FieldEditor label="Steps" description="Max agentic steps (positive integer)" advanced>
                <NumberEditor value={agent.steps ?? 1} onChange={(v) => updateAgent(name, { steps: v })} label="Steps" min={1} max={1000} step={1} />
              </FieldEditor>
            </div>

            <FieldEditor label="Color" description="Agent badge color (#RRGGBB)" advanced>
              <StringEditor value={agent.color ?? ""} onChange={(v) => updateAgent(name, { color: v || undefined })} label="Color" placeholder="#1E40AF" monospace />
            </FieldEditor>

            <FieldEditor label="Disabled" description="Disable this agent entirely">
              <BooleanEditor value={agent.disabled ?? false} onChange={(v) => updateAgent(name, { disabled: v || undefined })} label="Disable agent" />
            </FieldEditor>

            <FieldEditor label="System prompt" description="Replace the agent system prompt" advanced>
              <StringEditor value={agent.system ?? ""} onChange={(v) => updateAgent(name, { system: v || undefined })} label="System prompt" multiline monospace />
            </FieldEditor>

            <FieldEditor label="System append" description="Append to the system prompt. Supports file:// URIs" advanced>
              <StringEditor value={agent.system_append ?? ""} onChange={(v) => updateAgent(name, { system_append: v || undefined })} label="System append" multiline monospace />
            </FieldEditor>

            <FieldEditor label="Permissions" description="Ordered allow / ask / deny rules" advanced>
              <PermissionsEditor value={agent.permissions} onChange={(v) => updateAgent(name, { permissions: v.length > 0 ? v : undefined })} label="Agent permissions" />
            </FieldEditor>

            <FieldEditor label="Fallback chain" description="Model fallback chain for this agent" advanced>
              <FallbackChainEditor value={agent.fallbackChain} onChange={(v) => updateAgent(name, { fallbackChain: v })} />
            </FieldEditor>

            <FieldEditor label="Request options (JSON)" description="Provider request settings, headers and body" advanced>
              <StringEditor
                value={agent.request ? JSON.stringify(agent.request, null, 2) : ""}
                onChange={(v) => {
                  if (!v.trim()) { updateAgent(name, { request: undefined }); return }
                  try { updateAgent(name, { request: JSON.parse(v) }) } catch { /* keep draft */ }
                }}
                label="Request options"
                multiline
                monospace
              />
            </FieldEditor>
          </div>
        {/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .section { max-width: 52rem; }
  .section-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
    flex-wrap: wrap;
  }
  .section-head h2 { margin: 0; font-size: 1.25rem; font-weight: 700; color: var(--text); }
  .section-head p { margin: 0.2rem 0 0; font-size: 0.8125rem; color: var(--text-secondary); }
  .search-bar {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    padding: 0.25rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text-muted);
  }
  .search-input {
    border: none;
    background: transparent;
    color: var(--text);
    font-size: 0.8125rem;
    outline: none;
    width: 10rem;
  }
  .search-count { font-size: 0.6875rem; color: var(--text-muted); }
  .agent-list { display: flex; flex-direction: column; gap: 0.5rem; }
  .agent-card {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    overflow: hidden;
  }
  .agent-header {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    padding: 0.6rem 0.75rem;
    border: none;
    background: none;
    cursor: pointer;
    font-family: inherit;
    text-align: left;
  }
  .agent-header:hover { background: var(--hover); }
  .chevron { display: inline-flex; color: var(--text-muted); transition: transform 0.15s ease; }
  .chevron--open { transform: rotate(0deg); }
  .chevron:not(.chevron--open) { transform: rotate(-90deg); }
  .agent-name { font-size: 0.875rem; font-weight: 600; color: var(--text); }
  .tag {
    padding: 0.1rem 0.4rem;
    border-radius: 999px;
    background: var(--bg-subtle);
    border: 1px solid var(--border);
    font-size: 0.625rem;
    color: var(--text-secondary);
    font-family: ui-monospace, monospace;
  }
  .tag--model { color: var(--primary); border-color: var(--border-accent); }
  .tag--danger { color: var(--danger); background: var(--danger-soft); border-color: transparent; }
  .agent-body { padding: 0.75rem; border-top: 1px solid var(--border); background: var(--bg-subtle); }
  .body-toolbar { display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.5rem; }
  .body-hint { font-size: 0.6875rem; color: var(--text-muted); }
  .clear-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.2rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text-secondary);
    font-size: 0.6875rem;
    cursor: pointer;
  }
  .clear-btn:hover { color: var(--danger); border-color: var(--danger); }
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
  @media (max-width: 720px) { .two-col { grid-template-columns: 1fr; } }
</style>
