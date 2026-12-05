<script lang="ts">
  import { AlertTriangle, X } from "lucide-svelte"
  import {
    confirmState,
    resolveConfirm,
    type ConfirmOptions,
  } from "$lib/store/confirm-store"

  let request = $state<(ConfirmOptions & { id: number }) | null>(null)
  confirmState.subscribe((value) => (request = value))
  let confirmButton = $state<HTMLButtonElement | undefined>()

  function accept() {
    resolveConfirm(true)
  }
  function cancel() {
    resolveConfirm(false)
  }

  function onKeydown(event: KeyboardEvent) {
    if (!request) return
    if (event.key === "Escape") {
      event.preventDefault()
      cancel()
    }
  }

  $effect(() => {
    if (request) {
      // Move focus to the safest action when a dialog opens.
      confirmButton?.focus()
    }
  })
</script>

<svelte:window onkeydown={onKeydown} />

{#if request}
  <div class="overlay" role="presentation" onclick={(e) => e.target === e.currentTarget && cancel()}>
    <div
      class="dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-message"
    >
      <div class="dialog-head">
        <span class="dialog-icon" class:danger={request.danger}>
          <AlertTriangle size={18} aria-hidden="true" />
        </span>
        <h2 id="confirm-title">{request.title ?? "Confirm action"}</h2>
        <button class="close" type="button" onclick={cancel} aria-label="Cancel">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <p id="confirm-message">{request.message}</p>
      <div class="actions">
        <button class="btn" type="button" onclick={cancel}>
          {request.cancelLabel ?? "Cancel"}
        </button>
        <button
          class="btn"
          class:btn--danger={request.danger}
          class:btn--primary={!request.danger}
          type="button"
          bind:this={confirmButton}
          onclick={accept}
        >
          {request.confirmLabel ?? "Confirm"}
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 2000;
    display: grid;
    place-items: center;
    padding: 1rem;
    background: rgba(2, 6, 23, 0.45);
    backdrop-filter: blur(2px);
  }
  .dialog {
    width: min(26rem, 100%);
    padding: 1rem;
    border-radius: var(--radius-lg);
    background: var(--surface);
    border: 1px solid var(--border);
    box-shadow: var(--shadow-md);
  }
  .dialog-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .dialog-head h2 {
    flex: 1;
    margin: 0;
    font-size: 0.95rem;
    font-weight: 700;
    color: var(--text);
  }
  .dialog-icon {
    display: grid;
    place-items: center;
    width: 1.9rem;
    height: 1.9rem;
    border-radius: var(--radius-md);
    background: var(--accent-soft);
    color: var(--primary);
  }
  .dialog-icon.danger {
    background: var(--danger-soft);
    color: var(--danger);
  }
  .close {
    display: grid;
    place-items: center;
    width: 1.75rem;
    height: 1.75rem;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text-muted);
    cursor: pointer;
  }
  .close:hover {
    background: var(--hover);
    color: var(--text);
  }
  p {
    margin: 0.75rem 0 1rem;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  .btn {
    padding: 0.4rem 0.8rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text-secondary);
    font-family: inherit;
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
  }
  .btn:hover {
    background: var(--hover);
    color: var(--text);
  }
  .btn--danger {
    background: var(--danger);
    border-color: var(--danger);
    color: #fff;
  }
  .btn--danger:hover {
    background: color-mix(in srgb, var(--danger) 85%, black);
    color: #fff;
  }
  .btn--primary {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--on-primary);
  }
  .btn--primary:hover {
    background: var(--primary-hover);
    color: var(--on-primary);
  }
</style>
