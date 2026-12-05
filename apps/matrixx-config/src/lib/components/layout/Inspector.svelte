<script lang="ts">
  import { Check, ClipboardCopy, History, ShieldCheck, TriangleAlert } from "lucide-svelte"
  import { configStore } from "$lib/store/config-store"
  import { notificationStore } from "$lib/store/notification-store"
  import { confirmAction } from "$lib/store/confirm-store"
  import type { BackupInfo } from "$lib/config/utils/backup"
  import type { ValidationError } from "$lib/config/validator"

  type Tab = "preview" | "issues" | "backups"

  let tab = $state<Tab>("preview")
  let preview = $state("{}")
  let errors = $state<ValidationError[]>([])
  let backups = $state<BackupInfo[]>([])
  let savedAt = $state<string | null>(null)
  let copied = $state(false)
  let restoring = $state(false)

  configStore.jsonPreview.subscribe((v) => (preview = v))
  configStore.validation.subscribe((v) => (errors = v.errors))
  configStore.backups.subscribe((v) => (backups = v))
  configStore.savedAt.subscribe((v) => (savedAt = v))

  async function copyPreview() {
    try {
      await navigator.clipboard.writeText(preview)
      copied = true
      setTimeout(() => (copied = false), 1500)
    } catch {
      notificationStore.error("Clipboard unavailable")
    }
  }

  async function restore(index: number) {
    const confirmed = await confirmAction({
      title: `Restore backup #${index}?`,
      message:
        "This overwrites the current configuration file and discards any unsaved edits.",
      confirmLabel: "Restore",
      danger: true,
    })
    if (!confirmed) return
    restoring = true
    const restored = await configStore.restoreBackupVersion(index)
    restoring = false
    if (restored) notificationStore.success(`Restored backup #${index}`)
    else notificationStore.error("Restore failed")
  }

  function formatTime(ms?: number) {
    if (!ms) return "unknown"
    return new Date(ms).toLocaleString()
  }

  const issueCount = $derived(errors.length)
</script>

<aside class="inspector" aria-label="Inspector">
  <div class="tabs" role="tablist">
    <button
      class="tab"
      class:tab--active={tab === "preview"}
      role="tab"
      aria-selected={tab === "preview"}
      onclick={() => (tab = "preview")}
    >
      Preview
    </button>
    <button
      class="tab"
      class:tab--active={tab === "issues"}
      role="tab"
      aria-selected={tab === "issues"}
      onclick={() => (tab = "issues")}
    >
      Issues
      {#if issueCount > 0}<span class="count count--error">{issueCount}</span>{/if}
    </button>
    <button
      class="tab"
      class:tab--active={tab === "backups"}
      role="tab"
      aria-selected={tab === "backups"}
      onclick={() => (tab = "backups")}
    >
      Backups
    </button>
  </div>

  <div class="panel" role="tabpanel">
    {#if tab === "preview"}
      <div class="panel-toolbar">
        <span class="panel-hint">Serialized output (comments preserved where unchanged)</span>
        <button class="mini-btn" type="button" onclick={copyPreview}>
          {#if copied}<Check size={13} aria-hidden="true" /> Copied{:else}<ClipboardCopy size={13} aria-hidden="true" /> Copy{/if}
        </button>
      </div>
      <pre class="code"><code>{preview}</code></pre>
    {:else if tab === "issues"}
      {#if errors.length === 0}
        <div class="empty">
          <ShieldCheck size={22} aria-hidden="true" />
          <p>No schema violations.</p>
        </div>
      {:else}
        <ul class="issues">
          {#each errors as issue}
            <li class="issue">
              <TriangleAlert size={14} aria-hidden="true" class="issue-icon" />
              <div>
                <code class="issue-path">{issue.path || "config"}</code>
                <p class="issue-message">{issue.message}</p>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    {:else}
      <div class="panel-toolbar">
        <span class="panel-hint">
          {savedAt ? `Last saved ${new Date(savedAt).toLocaleTimeString()}` : "Not saved this session"}
        </span>
      </div>
      {#if backups.length === 0}
        <div class="empty">
          <History size={22} aria-hidden="true" />
          <p>No backups yet. One is created on each save.</p>
        </div>
      {:else}
        <ul class="backups">
          {#each backups as backup}
            <li class="backup">
              <div>
                <span class="backup-index">#{backup.index}</span>
                <span class="backup-time">{formatTime(backup.modifiedMs)}</span>
              </div>
              <button class="mini-btn" type="button" onclick={() => restore(backup.index)} disabled={restoring}>
                Restore
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  </div>
</aside>

<style>
  .inspector {
    width: var(--inspector-w);
    min-width: var(--inspector-w);
    height: 100vh;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border-left: 1px solid var(--border);
    overflow: hidden;
  }
  .tabs {
    display: flex;
    gap: 0.25rem;
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  .tab {
    flex: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.25rem;
    padding: 0.35rem 0.5rem;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: 0.75rem;
    font-weight: 500;
    cursor: pointer;
  }
  .tab:hover {
    background: var(--hover);
  }
  .tab--active {
    background: var(--accent-soft);
    color: var(--primary);
    font-weight: 600;
  }
  .count {
    padding: 0 0.3rem;
    border-radius: 999px;
    font-size: 0.625rem;
    font-weight: 700;
  }
  .count--error {
    background: var(--danger-soft);
    color: var(--danger);
  }
  .panel {
    flex: 1;
    overflow: auto;
    display: flex;
    flex-direction: column;
  }
  .panel-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  .panel-hint {
    font-size: 0.6875rem;
    color: var(--text-muted);
  }
  .mini-btn {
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
  .mini-btn:hover:not(:disabled) {
    background: var(--hover);
    color: var(--text);
  }
  .mini-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .code {
    margin: 0;
    padding: 0.75rem 1rem 0.75rem 0.75rem;
    overflow-x: auto;
    font-size: 0.6875rem;
    line-height: 1.6;
    white-space: pre;
    color: var(--text);
    background: var(--bg-subtle);
    min-height: 100%;
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    padding: 2rem 1rem;
    color: var(--text-muted);
    text-align: center;
  }
  .empty p {
    margin: 0;
    font-size: 0.8125rem;
  }
  .issues,
  .backups {
    list-style: none;
    margin: 0;
    padding: 0.5rem;
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }
  .issue,
  .backup {
    display: flex;
    gap: 0.5rem;
    padding: 0.5rem 0.625rem;
    border-radius: var(--radius-sm);
    background: var(--bg-subtle);
    border: 1px solid var(--border);
  }
  :global(.issue-icon) {
    color: var(--danger);
    flex-shrink: 0;
    margin-top: 2px;
  }
  .issue-path {
    font-size: 0.6875rem;
    color: var(--danger);
    font-family: ui-monospace, monospace;
  }
  .issue-message {
    margin: 0.125rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .backup {
    align-items: center;
    justify-content: space-between;
  }
  .backup-index {
    font-family: ui-monospace, monospace;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text);
  }
  .backup-time {
    display: block;
    font-size: 0.6875rem;
    color: var(--text-muted);
  }
</style>
