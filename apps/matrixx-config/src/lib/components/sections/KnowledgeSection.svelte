<script lang="ts">
  import { configStore } from "$lib/store/config-store"
  import type { KnowledgeHub } from "$lib/types"
  import FieldEditor from "$lib/components/config/FieldEditor.svelte"
  import StringEditor from "$lib/components/config/StringEditor.svelte"
  import EnumEditor from "$lib/components/config/EnumEditor.svelte"
  import ArrayEditor from "$lib/components/config/ArrayEditor.svelte"

  let config = $state(configStore.getSnapshot())
  configStore.subscribe((v) => (config = v))

  const SCOPE_OPTIONS = [
    { value: "global", label: "Global" },
    { value: "project", label: "Project" },
  ]
  const MODE_OPTIONS = [
    { value: "router-only", label: "Router only" },
    { value: "pinned", label: "Pinned" },
  ]

  function hubs(): KnowledgeHub[] {
    return config.knowledge?.hubs ?? []
  }

  function setHubs(h: KnowledgeHub[]) {
    configStore.updateConfig((c) => ({ ...c, knowledge: { ...c.knowledge, hubs: h } }))
  }

  function addHub() {
    setHubs([...hubs(), { name: "", path: "" }])
  }
</script>

<div class="section">
  <h2 class="section-title">Knowledge</h2>
  <p class="section-desc">External knowledge hubs and agent definition files.</p>

  <h3 class="group">Knowledge Hubs</h3>
  {#if hubs().length === 0}
    <p class="empty">No hubs registered.</p>
  {/if}
  {#each hubs() as hub, i}
    <div class="hub-card">
      <div class="hub-header">
        <span class="hub-index">Hub #{i + 1}</span>
        <button class="remove-btn" type="button" onclick={() => setHubs(hubs().filter((_, j) => j !== i))}>
          Remove
        </button>
      </div>
      <FieldEditor label="Name" description="Unique identifier used to reference this hub.">
        <StringEditor value={hub.name} onChange={(v) => { const n = [...hubs()]; n[i] = { ...hub, name: v }; setHubs(n) }} label="Hub name" monospace />
      </FieldEditor>
      <FieldEditor label="Path" description="Directory that holds the hub's documents and index.">
        <StringEditor value={hub.path} onChange={(v) => { const n = [...hubs()]; n[i] = { ...hub, path: v }; setHubs(n) }} label="Hub path" monospace />
      </FieldEditor>
      <FieldEditor label="Index" description="Entry-point file the hub loads first (default _index.md)." advanced>
        <StringEditor value={hub.index ?? "_index.md"} onChange={(v) => { const n = [...hubs()]; n[i] = { ...hub, index: v || undefined }; setHubs(n) }} label="Index" monospace />
      </FieldEditor>
      <FieldEditor label="Scope" description="Whether the hub applies globally or only to the current project." advanced>
        <EnumEditor value={hub.scope ?? ""} options={SCOPE_OPTIONS} onChange={(v) => { const n = [...hubs()]; n[i] = { ...hub, scope: (v || undefined) as KnowledgeHub["scope"] }; setHubs(n) }} label="Scope" placeholder="Default" />
      </FieldEditor>
      <FieldEditor label="Mode" description="router-only indexes lazily; pinned loads the hub eagerly." advanced>
        <EnumEditor value={hub.mode ?? ""} options={MODE_OPTIONS} onChange={(v) => { const n = [...hubs()]; n[i] = { ...hub, mode: (v || undefined) as KnowledgeHub["mode"] }; setHubs(n) }} label="Mode" placeholder="Default" />
      </FieldEditor>
      <FieldEditor label="Exclude" description="Glob patterns to skip while indexing this hub." advanced>
        <ArrayEditor value={hub.exclude ?? []} onChange={(v) => { const n = [...hubs()]; n[i] = { ...hub, exclude: v.length > 0 ? v : undefined }; setHubs(n) }} label="Exclude" placeholder="glob…" />
      </FieldEditor>
    </div>
  {/each}
  <button class="add-btn" type="button" onclick={addHub}>Add hub</button>

  <h3 class="group">Agent Definitions</h3>
  <FieldEditor label="Definition Paths" description="Paths to external agent definition files to load.">
    <ArrayEditor
      value={config.agent_definitions ?? []}
      onChange={(v) => configStore.updateConfig((c) => ({ ...c, agent_definitions: v.length > 0 ? v : undefined }))}
      label="Definitions"
      placeholder="Path…"
    />
  </FieldEditor>
</div>

<style>
  .section { max-width: 48rem; }
  .section-title { font-size: 1.25rem; font-weight: 700; margin: 0 0 0.25rem; }
  .section-desc { font-size: 0.875rem; color: var(--color-text-secondary); margin: 0 0 1rem; }
  .group { font-size: 0.9375rem; font-weight: 600; margin: 1.5rem 0 0.75rem; }
  .empty { font-size: 0.8125rem; color: var(--color-text-secondary); }
  .hub-card { border: 1px solid var(--color-border); border-radius: 0.5rem; padding: 0.75rem 0.875rem; margin-bottom: 0.625rem; }
  .hub-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem; }
  .hub-index { font-size: 0.8125rem; font-weight: 600; }
  .add-btn, .remove-btn { font-size: 0.75rem; padding: 0.375rem 0.625rem; border: 1px solid var(--color-border); border-radius: 0.375rem; color: var(--color-accent); background: transparent; cursor: pointer; }
</style>
