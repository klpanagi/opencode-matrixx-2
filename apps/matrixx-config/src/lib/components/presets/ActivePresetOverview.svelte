<script lang="ts">
  import { ArrowRight, Check, Layers } from "lucide-svelte"
  import { configStore } from "$lib/store/config-store"
  import { notificationStore } from "$lib/store/notification-store"
  import { uiStore } from "$lib/store/ui-store"
  import type { MatrixxConfig } from "$lib/types"

  let config = $state<MatrixxConfig>(configStore.getSnapshot())
  configStore.subscribe((v) => (config = v))

  const presetNames = $derived(Object.keys(config.model_presets ?? {}))
  const active = $derived(config.active_preset ?? "")

  function activate(name: string) {
    configStore.updateConfig((c) => ({ ...c, active_preset: name }))
    notificationStore.success(`Active model preset set to “${name}” (unsaved)`)
  }
</script>

<section class="preset-overview" aria-label="Active model preset">
  <div class="head">
    <h3><Layers size={15} aria-hidden="true" /> Active model preset</h3>
    <p>
      A Matrixx model preset is a named bundle of provider/model assignments
      (<code>default_model</code>, <code>agents</code>, <code>categories</code>).
      <code>active_preset</code> selects one; explicit per-agent/per-category
      models still win.
    </p>
  </div>

  {#if presetNames.length === 0}
    <div class="empty">
      <p>No model presets are defined in this config yet.</p>
      <button class="link-btn" type="button" onclick={() => uiStore.navigate("models")}>
        Create a model preset <ArrowRight size={14} aria-hidden="true" />
      </button>
    </div>
  {:else}
    <div class="chips">
      {#each presetNames as name}
        <button
          class="chip"
          class:chip--active={active === name}
          type="button"
          onclick={() => activate(name)}
          aria-pressed={active === name}
        >
          {#if active === name}<Check size={13} aria-hidden="true" />{/if}
          {name}
          {#if config.model_presets?.[name]?.default_model}
            <span class="chip-model">{config.model_presets[name]?.default_model}</span>
          {/if}
        </button>
      {/each}
    </div>
    {#if active && !presetNames.includes(active)}
      <p class="warn">active_preset “{active}” does not match any defined preset.</p>
    {/if}
    <button class="link-btn" type="button" onclick={() => uiStore.navigate("models")}>
      Manage model presets <ArrowRight size={14} aria-hidden="true" />
    </button>
  {/if}
</section>

<style>
  .preset-overview {
    margin-bottom: 1.75rem;
    padding: 0.875rem 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    box-shadow: var(--shadow-sm);
  }
  .head h3 {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    margin: 0 0 0.15rem;
    font-size: 0.9375rem;
    font-weight: 600;
    color: var(--text);
  }
  .head p {
    margin: 0 0 0.75rem;
    font-size: 0.75rem;
    line-height: 1.5;
    color: var(--text-secondary);
    max-width: 48rem;
  }
  .head code {
    padding: 0 0.2rem;
    border-radius: 3px;
    background: var(--bg-subtle);
    font-size: 0.6875rem;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    margin-bottom: 0.5rem;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.35rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface);
    color: var(--text-secondary);
    font-family: inherit;
    font-size: 0.8125rem;
    cursor: pointer;
    transition: border-color 0.15s ease, background 0.15s ease;
  }
  .chip:hover {
    border-color: var(--border-accent);
    background: var(--hover-accent);
  }
  .chip--active {
    border-color: var(--primary);
    background: var(--accent-soft);
    color: var(--primary);
    font-weight: 600;
  }
  .chip-model {
    font-family: ui-monospace, monospace;
    font-size: 0.625rem;
    color: var(--text-muted);
  }
  .chip--active .chip-model {
    color: var(--primary);
  }
  .link-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0;
    border: none;
    background: none;
    color: var(--primary);
    font-family: inherit;
    font-size: 0.75rem;
    font-weight: 500;
    cursor: pointer;
  }
  .link-btn:hover {
    text-decoration: underline;
  }
  .empty p {
    margin: 0 0 0.375rem;
    font-size: 0.8125rem;
    color: var(--text-muted);
  }
  .warn {
    margin: 0 0 0.375rem;
    font-size: 0.75rem;
    color: var(--warning);
  }
</style>
