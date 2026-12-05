<script lang="ts">
  import { Plus, Trash2 } from "lucide-svelte"
  import type { PermissionRule } from "$lib/types"

  let {
    value = [],
    onChange,
    label = "Permissions",
  }: {
    value?: PermissionRule[]
    onChange?: (v: PermissionRule[]) => void
    label?: string
  } = $props()

  // svelte-ignore state_referenced_locally (initial snapshot)
  let rules = $state<PermissionRule[]>([...(value ?? [])])

  $effect(() => {
    rules = [...(value ?? [])]
  })

  function emit(next: PermissionRule[]) {
    rules = next
    onChange?.(next)
  }

  function update(index: number, patch: Partial<PermissionRule>) {
    emit(rules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)))
  }

  function add() {
    emit([...rules, { action: "*", resource: "*", effect: "ask" }])
  }

  function remove(index: number) {
    emit(rules.filter((_, i) => i !== index))
  }
</script>

<div class="permissions" role="group" aria-label={label}>
  {#if rules.length === 0}
    <p class="empty">No rules — inherited from the agent defaults.</p>
  {/if}
  {#each rules as rule, index}
    <div class="row">
      <input
        class="input"
        value={rule.action}
        oninput={(e) => update(index, { action: e.currentTarget.value })}
        placeholder="action (e.g. bash, edit)"
        aria-label={`Rule ${index + 1} action`}
      />
      <input
        class="input"
        value={rule.resource}
        oninput={(e) => update(index, { resource: e.currentTarget.value })}
        placeholder="resource (e.g. *)"
        aria-label={`Rule ${index + 1} resource`}
      />
      <select
        class="select"
        value={rule.effect}
        onchange={(e) => update(index, { effect: e.currentTarget.value as PermissionRule["effect"] })}
        aria-label={`Rule ${index + 1} effect`}
      >
        <option value="allow">allow</option>
        <option value="ask">ask</option>
        <option value="deny">deny</option>
      </select>
      <button class="remove" type="button" onclick={() => remove(index)} aria-label={`Remove rule ${index + 1}`}>
        <Trash2 size={14} aria-hidden="true" />
      </button>
    </div>
  {/each}
  <button class="add" type="button" onclick={add}>
    <Plus size={14} aria-hidden="true" /> Add rule
  </button>
</div>

<style>
  .permissions {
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
  .select {
    padding: 0.35rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font-size: 0.8125rem;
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
  .add {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    align-self: flex-start;
    padding: 0.3rem 0.6rem;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--primary);
    font-size: 0.75rem;
    cursor: pointer;
  }
  .add:hover {
    background: var(--hover-accent);
  }
</style>
