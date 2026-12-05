<script lang="ts">
  import { AlertTriangle, CheckCircle2, Info, X } from "lucide-svelte"
  import { notificationStore } from "$lib/store/notification-store"
  import type { Toast } from "$lib/types"

  let toasts = $state<Toast[]>([])
  notificationStore.toasts.subscribe((v) => (toasts = v))

  function remove(id: string) {
    notificationStore.remove(id)
  }
</script>

{#if toasts.length > 0}
  <div class="toast-container" role="status" aria-live="polite" aria-label="Notifications">
    {#each toasts as toast (toast.id)}
      <div class="toast toast--{toast.type}">
        <span class="toast-icon" aria-hidden="true">
          {#if toast.type === "success"}<CheckCircle2 size={16} />
          {:else if toast.type === "error"}<AlertTriangle size={16} />
          {:else if toast.type === "warning"}<AlertTriangle size={16} />
          {:else}<Info size={16} />{/if}
        </span>
        <span class="toast-message">{toast.message}</span>
        <button class="toast-close" onclick={() => remove(toast.id)} aria-label="Dismiss notification">
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    {/each}
  </div>
{/if}

<style>
  .toast-container {
    position: fixed;
    bottom: 1rem;
    right: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    z-index: 1000;
    max-width: 24rem;
  }
  .toast {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.65rem 0.75rem;
    border-radius: var(--radius-md);
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-md);
    font-size: 0.8125rem;
    animation: slideIn 0.18s ease-out;
  }
  .toast--success { border-left: 3px solid var(--success); }
  .toast--error { border-left: 3px solid var(--danger); }
  .toast--warning { border-left: 3px solid var(--warning); }
  .toast--info { border-left: 3px solid var(--primary); }
  .toast-icon { display: inline-flex; flex-shrink: 0; }
  .toast--success .toast-icon { color: var(--success); }
  .toast--error .toast-icon { color: var(--danger); }
  .toast--warning .toast-icon { color: var(--warning); }
  .toast--info .toast-icon { color: var(--primary); }
  .toast-message { flex: 1; color: var(--text); }
  .toast-close {
    display: grid;
    place-items: center;
    padding: 0.15rem;
    border: none;
    background: none;
    color: var(--text-muted);
    cursor: pointer;
    border-radius: var(--radius-sm);
  }
  .toast-close:hover { color: var(--text); background: var(--hover); }
  @keyframes slideIn {
    from { transform: translateX(30%); opacity: 0; }
    to { transform: translateX(0); opacity: 1; }
  }
</style>
