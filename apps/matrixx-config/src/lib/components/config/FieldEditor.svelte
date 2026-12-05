<script lang="ts">
  let {
    label,
    description = "",
    advanced = false,
    error = "",
    children,
  }: {
    label: string
    description?: string
    advanced?: boolean
    error?: string
    children?: import("svelte").Snippet
  } = $props()

  const uid = $props.id()
  // svelte-ignore state_referenced_locally (initial collapsed state snapshot)
  let expanded = $state(!advanced)
</script>

<div
  class="field-editor"
  class:field-editor--advanced={advanced}
  class:field-editor--error={!!error}
  role="group"
  aria-labelledby={`${uid}-label`}
  aria-describedby={description ? `${uid}-description` : undefined}
>
  <div class="field-header">
    <span class="field-label" id={`${uid}-label`}>
      {label}
      {#if advanced}
        <span class="badge-advanced">Advanced</span>
      {/if}
    </span>
    {#if advanced}
      <button
        class="toggle-btn"
        type="button"
        onclick={() => (expanded = !expanded)}
        aria-expanded={expanded}
        aria-controls={`${uid}-content`}
      >
        {expanded ? "Hide" : "Show"}
      </button>
    {/if}
  </div>
  {#if description}
    <p class="field-description" id={`${uid}-description`}>{description}</p>
  {/if}
  {#if error}
    <p class="field-error" role="alert">{error}</p>
  {/if}
  {#if !advanced || expanded}
    <div id={`${uid}-content`} class="field-content">
      {#if children}
        {@render children()}
      {/if}
    </div>
  {/if}
</div>

<style>
  .field-editor {
    margin-bottom: 0.75rem;
    padding: 0.75rem 1rem;
    border-radius: var(--radius-md);
    background: var(--surface);
    border: 1px solid var(--border);
    transition: border-color 0.15s ease;
  }
  .field-editor:focus-within {
    border-color: var(--border-strong);
  }
  .field-editor--error {
    border-color: var(--danger);
  }
  .field-editor--advanced {
    background: var(--bg-subtle);
  }
  .field-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .field-label {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text);
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .badge-advanced {
    font-size: 0.625rem;
    font-weight: 600;
    padding: 0.125rem 0.375rem;
    border-radius: 999px;
    background: var(--warning-soft);
    color: var(--warning);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .toggle-btn {
    font-size: 0.75rem;
    font-weight: 500;
    padding: 0.25rem 0.625rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--primary);
    cursor: pointer;
    transition: background 0.15s ease;
  }
  .toggle-btn:hover {
    background: var(--hover-accent);
  }
  .field-description {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0.375rem 0 0;
    line-height: 1.45;
  }
  .field-error {
    font-size: 0.8125rem;
    color: var(--danger);
    margin: 0.375rem 0 0;
    font-weight: 500;
  }
  .field-content {
    margin-top: 0.625rem;
  }
</style>
