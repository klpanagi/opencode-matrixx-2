<script lang="ts">
  import { ChevronDown } from "lucide-svelte"
  import { configStore } from "$lib/store/config-store"
  import type { ModelPreset } from "$lib/types"
  import FieldEditor from "$lib/components/config/FieldEditor.svelte"
  import StringEditor from "$lib/components/config/StringEditor.svelte"
  import PresetEntriesEditor from "$lib/components/config/PresetEntriesEditor.svelte"

  let config = $state(configStore.getSnapshot())
  configStore.subscribe((v) => (config = v))

  // svelte-ignore state_referenced_locally (initial accordion snapshot)
  let expanded = $state<Set<string>>(
    new Set(config.active_preset ? [config.active_preset] : []),
  )
  let newPreset = $state("")

  function toggle(n: string) {
    const next = new Set(expanded)
    if (next.has(n)) next.delete(n)
    else next.add(n)
    expanded = next
  }

  function presets(): Record<string, ModelPreset> {
    return config.model_presets ?? {}
  }

  function setPresets(p: Record<string, ModelPreset> | undefined) {
    configStore.updateConfig((c) => ({
      ...c,
      model_presets: p && Object.keys(p).length > 0 ? p : undefined,
    }))
  }

  function addPreset() {
    const n = newPreset.trim()
    if (!n || presets()[n]) return
    setPresets({ ...presets(), [n]: {} })
    newPreset = ""
    const next = new Set(expanded)
    next.add(n)
    expanded = next
  }

  function removePreset(n: string) {
    const next = { ...presets() }
    delete next[n]
    configStore.updateConfig((c) => ({
      ...c,
      model_presets: Object.keys(next).length > 0 ? next : undefined,
      active_preset: c.active_preset === n ? undefined : c.active_preset,
    }))
  }

  function updatePreset(n: string, patch: Partial<ModelPreset>) {
    setPresets({ ...presets(), [n]: { ...presets()[n], ...patch } })
  }

  function jsonText(v: unknown): string {
    if (v === undefined) return ""
    try {
      return JSON.stringify(v, null, 2)
    } catch {
      return ""
    }
  }

  function parseJson(text: string): unknown | undefined {
    const t = text.trim()
    if (!t) return undefined
    try {
      return JSON.parse(t)
    } catch {
      return undefined
    }
  }
</script>

<div class="section">
  <h2 class="section-title">Models & Presets</h2>
  <p class="section-desc">Named provider/model bundles, active preset, and config-driven requirements.</p>

  <FieldEditor label="Active Preset" description="Selects the model preset applied at config load">
    <select
      class="select"
      value={config.active_preset ?? ""}
      onchange={(e) =>
        configStore.updateConfig((c) => ({
          ...c,
          active_preset: e.currentTarget.value || undefined,
        }))}
      aria-label="Active model preset"
    >
      <option value="">None</option>
      {#each Object.keys(presets()) as pname}
        <option value={pname}>{pname}</option>
      {/each}
      {#if config.active_preset && !presets()[config.active_preset]}
        <option value={config.active_preset}>{config.active_preset} (undefined)</option>
      {/if}
    </select>
  </FieldEditor>

  <FieldEditor label="Model Presets" description="Static bundles: default_model plus per-agent and per-category models">
    <div class="preset-add">
      <StringEditor
        value={newPreset}
        onChange={(v) => (newPreset = v)}
        label="New preset name"
        placeholder="New preset name…"
        monospace
      />
      <button class="add-btn" type="button" onclick={addPreset} disabled={!newPreset.trim()}>
        Add
      </button>
    </div>
    {#if Object.keys(presets()).length === 0}
      <p class="empty">No presets defined.</p>
    {/if}
    {#each Object.entries(presets()) as [pname, preset]}
      <div class="preset-card">
        <button class="preset-header" type="button" onclick={() => toggle(pname)} aria-expanded={expanded.has(pname)}>
          <span class="preset-name">{pname}</span>
          <span class="preset-chevron" class:preset-chevron--open={expanded.has(pname)}>
            <ChevronDown size={15} aria-hidden="true" />
          </span>
        </button>
        {#if expanded.has(pname)}
          <div class="preset-body">
            <FieldEditor label="Default Model" description="Applied when an entry has no explicit model">
              <StringEditor
                value={preset.default_model ?? ""}
                onChange={(v) => updatePreset(pname, { default_model: v || undefined })}
                label="Default model"
                placeholder="provider/model"
                monospace
              />
            </FieldEditor>
            <FieldEditor label="Agents" description="Per-agent model overrides for this preset" advanced>
              <PresetEntriesEditor
                value={preset.agents}
                onChange={(v) => updatePreset(pname, { agents: v })}
                label="Preset agents"
                namePlaceholder="agent name"
              />
            </FieldEditor>
            <FieldEditor label="Categories" description="Per-category model overrides for this preset" advanced>
              <PresetEntriesEditor
                value={preset.categories}
                onChange={(v) => updatePreset(pname, { categories: v })}
                label="Preset categories"
                namePlaceholder="category name"
              />
            </FieldEditor>
            <button class="remove-btn" type="button" onclick={() => removePreset(pname)}>
              Remove preset
            </button>
          </div>
        {/if}
      </div>
    {/each}
  </FieldEditor>

  <FieldEditor label="Model Requirements" description="Config-driven fallback chains and provider constraints (JSON)" advanced>
    <StringEditor
      value={jsonText(config.modelRequirements)}
      onChange={(v) => {
        const parsed = parseJson(v)
        if (v.trim() && parsed === undefined) return
        configStore.updateConfig((c) => ({
          ...c,
          modelRequirements: (parsed ?? undefined) as typeof c.modelRequirements,
        }))
      }}
      label="Model requirements JSON"
      placeholder="agents and categories maps"
      multiline
      monospace
    />
  </FieldEditor>

  <FieldEditor label="Complexity Downgrades" description="Per-category complexity downgrade targets (JSON)" advanced>
    <StringEditor
      value={jsonText(config.complexityDowngrades)}
      onChange={(v) => {
        const parsed = parseJson(v)
        if (v.trim() && parsed === undefined) return
        configStore.updateConfig((c) => ({
          ...c,
          complexityDowngrades: (parsed ?? undefined) as typeof c.complexityDowngrades,
        }))
      }}
      label="Complexity downgrades JSON"
      placeholder="source level to model map"
      multiline
      monospace
    />
  </FieldEditor>
</div>

<style>
  .section { max-width: 48rem; }
  .section-title { font-size: 1.25rem; font-weight: 700; color: var(--color-text-primary); margin: 0 0 0.25rem; }
  .section-desc { font-size: 0.875rem; color: var(--color-text-secondary); margin: 0 0 1.5rem; }
  .preset-add { display: flex; gap: 0.5rem; align-items: center; margin-bottom: 0.75rem; }
  .add-btn, .remove-btn { font-size: 0.75rem; padding: 0.375rem 0.625rem; border: 1px solid var(--color-border); border-radius: 0.375rem; background: var(--color-surface); color: var(--color-accent); cursor: pointer; white-space: nowrap; }
  .empty { font-size: 0.8125rem; color: var(--color-text-secondary); }
  .preset-card { border: 1px solid var(--color-border); border-radius: 0.5rem; margin-bottom: 0.5rem; overflow: hidden; }
  .preset-header { display: flex; justify-content: space-between; width: 100%; padding: 0.625rem 0.875rem; border: none; background: none; cursor: pointer; font-family: inherit; }
  .preset-name { font-weight: 600; font-size: 0.875rem; font-family: monospace; }
  .preset-chevron {
    display: inline-flex;
    color: var(--text-muted);
    transition: transform 0.15s ease;
    transform: rotate(-90deg);
  }
  .preset-chevron--open {
    transform: rotate(0deg);
  }
  .select {
    padding: 0.4rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font-size: 0.8125rem;
    font-family: inherit;
    min-width: 14rem;
  }
  .preset-body { padding: 0 0.875rem 0.75rem; border-top: 1px solid var(--color-border); padding-top: 0.75rem; }
</style>
