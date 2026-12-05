<script lang="ts">
  import "../app.css"
  import { onMount } from "svelte"
  import Sidebar from "$lib/components/layout/Sidebar.svelte"
  import TopBar from "$lib/components/layout/TopBar.svelte"
  import Inspector from "$lib/components/layout/Inspector.svelte"
  import ToastContainer from "$lib/components/layout/ToastContainer.svelte"
  import ConfirmDialog from "$lib/components/layout/ConfirmDialog.svelte"
  import { confirmAction } from "$lib/store/confirm-store"
  import { configStore } from "$lib/store/config-store"
  import { uiStore } from "$lib/store/ui-store"

  let { children }: { children?: import("svelte").Snippet } = $props()

  let inspectorOpen = $state(true)
  uiStore.inspectorOpen.subscribe((v) => (inspectorOpen = v))

  onMount(() => {
    configStore.load()

    let dirty = false
    const unsubscribeDirty = configStore.dirty.subscribe((v) => (dirty = v))
    let unlistenClose: (() => void) | undefined

    // Only Tauri exposes window.__TAURI_INTERNALS__; calling getCurrentWindow()
    // in a plain browser throws before the promise can be caught.
    const inTauri =
      typeof window !== "undefined" && "__TAURI_INTERNALS__" in window
    if (inTauri) {
      void import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) => {
          const appWindow = getCurrentWindow()
          return appWindow.onCloseRequested(async (event) => {
            if (!dirty) return
            event.preventDefault()
            const leave = await confirmAction({
              title: "Unsaved changes",
              message:
                "You have unsaved configuration changes. Close without saving?",
              confirmLabel: "Close without saving",
              danger: true,
            })
            if (leave) await appWindow.destroy()
          })
        })
        .then((fn) => (unlistenClose = fn))
        .catch(() => {
          /* window API unavailable */
        })
    }

    return () => {
      unsubscribeDirty()
      unlistenClose?.()
    }
  })
</script>

<a class="skip-link" href="#main-content">Skip to content</a>

<div class="app-shell">
  <Sidebar />
  <div class="workspace">
    <TopBar />
    <div class="workbench">
      <main class="main-content" id="main-content" tabindex="-1">
        {#if children}{@render children()}{/if}
      </main>
      {#if inspectorOpen}
        <Inspector />
      {/if}
    </div>
  </div>
</div>

<ToastContainer />
<ConfirmDialog />

<style>
  .skip-link {
    position: absolute;
    left: -999px;
    top: 0;
    z-index: 100;
    padding: 0.5rem 0.75rem;
    background: var(--primary);
    color: var(--on-primary);
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
  }
  .skip-link:focus {
    left: 0.5rem;
    top: 0.5rem;
  }
  .app-shell {
    display: flex;
    height: 100vh;
    overflow: hidden;
    background: var(--bg);
  }
  .workspace {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }
  .workbench {
    display: flex;
    flex: 1;
    min-height: 0;
  }
  .main-content {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    padding: 1.5rem 1.75rem 4rem;
    scroll-behavior: smooth;
  }
  @media (max-width: 1180px) {
    .workbench :global(.inspector) {
      display: none;
    }
  }
</style>
