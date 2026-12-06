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
      {#if description}
        <span class="tooltip-wrap">
          <button
            class="info-btn"
            type="button"
            aria-label={`About ${label}`}
            aria-describedby={`${uid}-description`}
          >
            ?
          </button>
          <span class="tooltip" role="tooltip" id={`${uid}-description`}>{description}</span>
        </span>
      {/if}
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
    flex-wrap: wrap;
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
  .tooltip-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
  }
  .info-btn {
    display: inline-grid;
    place-items: center;
    width: 1rem;
    height: 1rem;
    padding: 0;
    border-radius: 50%;
    border: 1px solid var(--border-strong);
    background: var(--surface-2);
    color: var(--text-secondary);
    font-size: 0.625rem;
    font-weight: 700;
    line-height: 1;
    cursor: help;
  }
  .info-btn:hover {
    color: var(--primary);
    border-color: var(--primary);
  }
  .info-btn:focus-visible {
    color: var(--primary);
    border-color: var(--primary);
    outline: 2px solid var(--ring);
    outline-offset: 1px;
  }
  .tooltip {
    position: absolute;
    bottom: calc(100% + 0.5rem);
    left: 0;
    z-index: 50;
    width: max-content;
    max-width: 18rem;
    padding: 0.5rem 0.625rem;
    border-radius: var(--radius-sm);
    background: var(--text);
    color: var(--surface);
    font-size: 0.75rem;
    font-weight: 400;
    line-height: 1.4;
    text-align: left;
    white-space: normal;
    box-shadow: var(--shadow-sm);
    opacity: 0;
    visibility: hidden;
    transform: translateY(2px);
    transition: opacity 0.12s ease, transform 0.12s ease, visibility 0.12s;
    pointer-events: none;
  }
  .tooltip-wrap:hover .tooltip,
  .tooltip-wrap:focus-within .tooltip {
    opacity: 1;
    visibility: visible;
    transform: translateY(0);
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
