<script lang="ts">
  import {
    AlertTriangle,
    CheckCircle2,
    FolderOpen,
    PanelRight,
    RotateCcw,
    Save,
    Undo2,
  } from "lucide-svelte"
  import { configStore } from "$lib/store/config-store"
  import { notificationStore } from "$lib/store/notification-store"
  import { confirmAction } from "$lib/store/confirm-store"
  import { SECTIONS, uiStore } from "$lib/store/ui-store"
  import type { SectionId } from "$lib/types"

  let activeSection = $state<SectionId>("dashboard")
  let dirty = $state(false)
  let saving = $state(false)
  let loading = $state(false)
  let path = $state("")
  let exists = $state(false)
  let errorCount = $state(0)
  let inspectorOpen = $state(true)
  let readOnly = $state(false)

  uiStore.activeSection.subscribe((v) => (activeSection = v))
  uiStore.inspectorOpen.subscribe((v) => (inspectorOpen = v))
  configStore.dirty.subscribe((v) => (dirty = v))
  configStore.saving.subscribe((v) => (saving = v))
  configStore.loading.subscribe((v) => (loading = v))
  configStore.path.subscribe((v) => (path = v))
  configStore.exists.subscribe((v) => (exists = v))
  configStore.canWrite.subscribe((v) => (readOnly = !v))
  configStore.validation.subscribe((v) => (errorCount = v.errors.length))

  const section = $derived(SECTIONS.find((s) => s.id === activeSection) ?? SECTIONS[0]!)

  async function onSave() {
    const ok = await configStore.save()
    if (ok) notificationStore.success("Configuration saved")
    else if (readOnly)
      notificationStore.error("Saving requires the Matrixx desktop app")
    else notificationStore.error("Save failed — check the validation panel")
  }

  async function onReload() {
    await configStore.reload()
    notificationStore.info(
      readOnly ? "Reloaded preview defaults" : "Reloaded configuration from disk",
    )
  }

  async function onReset() {
    const ok = await confirmAction({
      title: "Reset configuration?",
      message:
        "Every field will be reset to library defaults. Unsaved changes are lost.",
      confirmLabel: "Reset",
      danger: true,
    })
    if (!ok) return
    configStore.reset()
    notificationStore.info("Reset to defaults (not saved)")
  }
</script>

<header class="topbar">
  <div class="topbar-heading">
    <h1>{section.label}</h1>
    <p>{section.description}</p>
  </div>

  <div class="topbar-meta">
    <span class="path-chip" title={path || "Resolving config path…"}>
      <FolderOpen size={14} aria-hidden="true" />
      <span class="path-text">{path || "Resolving…"}</span>
      <span class="dot" class:dot--on={exists} title={exists ? "File exists" : "File will be created"}></span>
    </span>

    {#if errorCount > 0}
      <span class="status status--error">
        <AlertTriangle size={14} aria-hidden="true" />
        {errorCount} issue{errorCount === 1 ? "" : "s"}
      </span>
    {:else}
      <span class="status status--ok">
        <CheckCircle2 size={14} aria-hidden="true" />
        Valid
      </span>
    {/if}
  </div>

  <div class="topbar-actions">
    {#if readOnly}
      <span class="dirty-badge dirty-badge--readonly" title="Browser preview — changes cannot be written to disk">Read-only</span>
    {/if}
    {#if dirty && !readOnly}
      <span class="dirty-badge" role="status">Unsaved</span>
    {/if}
    <button
      class="icon-btn"
      type="button"
      onclick={() => uiStore.toggleInspector()}
      aria-label={inspectorOpen ? "Hide inspector" : "Show inspector"}
      aria-pressed={inspectorOpen}
      title="Toggle inspector"
    >
      <PanelRight size={16} aria-hidden="true" />
    </button>
    <button class="btn btn--ghost" type="button" onclick={onReload} disabled={loading || saving} title="Reload from disk">
      <RotateCcw size={15} aria-hidden="true" />
      Reload
    </button>
    <button class="btn btn--ghost" type="button" onclick={onReset} disabled={loading || saving} title="Reset to defaults">
      <Undo2 size={15} aria-hidden="true" />
      Reset
    </button>
    <button class="btn btn--primary" type="button" onclick={onSave} disabled={!dirty || saving || readOnly} title={readOnly ? "Saving requires the desktop app" : "Save to disk"}>
      <Save size={15} aria-hidden="true" />
      {saving ? "Saving…" : "Save"}
    </button>
  </div>
</header>

<style>
  .topbar {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 0.75rem 1.75rem;
    background: color-mix(in srgb, var(--surface) 92%, transparent);
    backdrop-filter: blur(6px);
    border-bottom: 1px solid var(--border);
    min-height: 3.75rem;
    position: sticky;
    top: 0;
    z-index: 20;
  }
  .topbar-heading {
    min-width: 9rem;
  }
  .topbar-heading h1 {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--text);
  }
  .topbar-heading p {
    margin: 0.1rem 0 0;
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .topbar-meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex: 1;
    min-width: 0;
  }
  .path-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    max-width: 26rem;
    height: 2rem;
    padding: 0 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: 0.75rem;
    font-family: ui-monospace, monospace;
  }
  .path-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dot {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 50%;
    background: var(--text-muted);
    flex-shrink: 0;
  }
  .dot--on {
    background: var(--success);
  }
  .status {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    height: 1.5rem;
    padding: 0 0.5rem;
    border-radius: 999px;
    font-size: 0.6875rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .status--ok {
    background: var(--success-soft);
    color: var(--success);
  }
  .status--error {
    background: var(--danger-soft);
    color: var(--danger);
  }
  .topbar-actions {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }
  .dirty-badge {
    display: inline-flex;
    align-items: center;
    height: 1.5rem;
    padding: 0 0.5rem;
    border-radius: 999px;
    background: var(--warning-soft);
    color: var(--warning);
    font-size: 0.6875rem;
    font-weight: 600;
  }
  .dirty-badge--readonly {
    background: var(--bg-subtle);
    color: var(--text-muted);
    border: 1px solid var(--border);
  }
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    height: 2rem;
    padding: 0 0.75rem;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    font-family: inherit;
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.15s ease, opacity 0.15s ease;
    background: var(--surface);
    color: var(--text-secondary);
  }
  .btn:hover:not(:disabled) {
    background: var(--hover);
    color: var(--text);
  }
  .btn--primary {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--on-primary);
  }
  .btn--primary:hover:not(:disabled) {
    background: var(--primary-hover);
    border-color: var(--primary-hover);
    color: var(--on-primary);
  }
  .btn:disabled {
    cursor: not-allowed;
    opacity: 0.6;
  }
  .btn--primary:disabled {
    background: transparent;
    border-color: var(--border);
    color: var(--text-muted);
    opacity: 1;
  }
  .icon-btn {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text-secondary);
    cursor: pointer;
  }
  .icon-btn:hover {
    background: var(--hover);
    color: var(--text);
  }
  .icon-btn[aria-pressed="true"] {
    background: var(--accent-soft);
    color: var(--primary);
    border-color: var(--border-accent);
  }
</style>
