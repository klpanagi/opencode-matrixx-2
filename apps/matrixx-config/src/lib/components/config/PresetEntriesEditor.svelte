<script lang="ts">
  import { Plus, Trash2 } from "lucide-svelte"
  import type { ModelPresetEntry } from "$lib/types"

  let {
    value = {},
    onChange,
    label = "Entries",
    namePlaceholder = "agent or category",
  }: {
    value?: Record<string, ModelPresetEntry>
    onChange?: (v: Record<string, ModelPresetEntry> | undefined) => void
    label?: string
    namePlaceholder?: string
  } = $props()

  let newName = $state("")
  const rows = $derived(Object.entries(value ?? {}))

  function emit(next: Record<string, ModelPresetEntry>) {
    onChange?.(Object.keys(next).length > 0 ? next : undefined)
  }

  function rename(oldName: string, nextName: string) {
    const key = nextName.trim()
    if (!key || (key !== oldName && key in value)) return
    const next: Record<string, ModelPresetEntry> = {}
    for (const [name, entry] of Object.entries(value)) {
      next[name === oldName ? key : name] = entry
    }
    emit(next)
  }

  function update(name: string, patch: Partial<ModelPresetEntry>) {
    const entry = { ...(value[name] ?? { model: "" }), ...patch }
    emit({ ...value, [name]: entry })
  }

  function remove(name: string) {
    const next = { ...value }
    delete next[name]
    emit(next)
  }

  function add() {
    const key = newName.trim()
    if (!key || key in value) return
    emit({ ...value, [key]: { model: "" } })
    newName = ""
  }
</script>

<div class="entries" role="group" aria-label={label}>
  {#if rows.length === 0}
    <p class="empty">No entries.</p>
  {/if}
  {#each rows as [name, entry]}
    <div class="row">
      <input
        class="input input--name"
        value={name}
        onchange={(e) => rename(name, e.currentTarget.value)}
        aria-label={`${label} name for ${name}`}
        placeholder={namePlaceholder}
      />
      <input
        class="input"
        value={entry.model}
        onchange={(e) => update(name, { model: e.currentTarget.value.trim() })}
        aria-label={`${label} model for ${name}`}
        placeholder="provider/model"
      />
      <input
        class="input input--variant"
        value={entry.variant ?? ""}
        onchange={(e) => update(name, { variant: e.currentTarget.value.trim() || undefined })}
        aria-label={`${label} variant for ${name}`}
        placeholder="variant"
      />
      <button class="remove" type="button" onclick={() => remove(name)} aria-label={`Remove ${name}`}>
        <Trash2 size={14} aria-hidden="true" />
      </button>
    </div>
  {/each}
  <div class="row row--add">
    <input
      class="input input--name"
      bind:value={newName}
      placeholder={namePlaceholder}
      aria-label={`New ${label} name`}
    />
    <button class="add" type="button" onclick={add} disabled={!newName.trim()}>
      <Plus size={14} aria-hidden="true" /> Add
    </button>
  </div>
</div>

<style>
  .entries {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }
  .empty {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-muted);
    font-style: italic;
  }
  .row {
    display: flex;
    gap: 0.375rem;
    align-items: center;
  }
  .input {
    flex: 1;
    min-width: 0;
    padding: 0.35rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font-size: 0.8125rem;
    font-family: ui-monospace, monospace;
  }
  .input--name {
    max-width: 10rem;
  }
  .input--variant {
    max-width: 8rem;
  }
  .remove {
    display: grid;
    place-items: center;
    width: 1.9rem;
    height: 1.9rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--danger);
    cursor: pointer;
  }
  .remove:hover {
    background: var(--danger-soft);
  }
  .row--add {
    margin-top: 0.25rem;
  }
  .add {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.3rem 0.6rem;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--primary);
    font-size: 0.75rem;
    cursor: pointer;
  }
  .add:hover:not(:disabled) {
    background: var(--hover-accent);
  }
  .add:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
