<script lang="ts">
  import {
    Activity,
    BookOpen,
    Bot,
    Filter,
    Layers,
    LayoutDashboard,
    ListChecks,
    Moon,
    Search,
    Settings,
    Shield,
    SlidersHorizontal,
    Sun,
    Tags,
    ToggleRight,
    Wrench,
    Zap,
  } from "lucide-svelte"
  import { SECTION_GROUPS, SECTIONS, uiStore } from "$lib/store/ui-store"
  import type { SectionId } from "$lib/types"
  import { configStore } from "$lib/store/config-store"

  const ICONS = {
    Activity,
    BookOpen,
    Bot,
    Filter,
    Layers,
    LayoutDashboard,
    ListChecks,
    Settings,
    Shield,
    SlidersHorizontal,
    Tags,
    ToggleRight,
    Wrench,
    Zap,
  } as const

  let activeSection = $state<SectionId>("dashboard")
  let filtered = $state(SECTIONS)
  let query = $state("")
  let theme = $state("light")
  const schemaVersion = configStore.schemaVersion

  uiStore.activeSection.subscribe((v) => (activeSection = v))
  uiStore.filteredSections.subscribe((v) => (filtered = v))
  uiStore.theme.subscribe((v) => (theme = v))
  uiStore.searchQuery.subscribe((v) => (query = v))

  function onSearch(e: Event) {
    query = (e.currentTarget as HTMLInputElement).value
    uiStore.search(query)
  }

  function sectionsFor(group: string) {
    return filtered.filter((s) => s.group === group)
  }

  const searching = $derived(query.trim().length > 0)
</script>

<aside class="sidebar" role="navigation" aria-label="Configuration sections">
  <div class="sidebar-header">
    <span class="brand-mark" aria-hidden="true">M</span>
    <div class="brand-text">
      <span class="sidebar-brand">Matrixx Studio</span>
      <span class="sidebar-sub">Config console</span>
    </div>
  </div>

  <div class="sidebar-search">
    <Search size={15} class="search-icon" aria-hidden="true" />
    <input
      type="search"
      class="search-input"
      placeholder="Search settings…"
      aria-label="Search sections"
      value={query}
      oninput={onSearch}
    />
  </div>

  <nav class="sidebar-nav">
    {#each SECTION_GROUPS as group}
      {@const items = searching ? filtered.filter((s) => s.group === group) : sectionsFor(group)}
      {#if items.length > 0}
        <div class="nav-group">
          <span class="nav-group-label">{group}</span>
          {#each items as section}
            {@const Icon = ICONS[section.icon as keyof typeof ICONS] ?? Settings}
            <button
              class="nav-item"
              class:nav-item--active={activeSection === section.id}
              onclick={() => uiStore.navigate(section.id)}
              aria-current={activeSection === section.id ? "page" : undefined}
              title={section.description}
            >
              <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
              <span class="nav-label">{section.label}</span>
            </button>
          {/each}
        </div>
      {/if}
    {/each}
    {#if searching && filtered.length === 0}
      <p class="nav-empty">No sections match “{query}”.</p>
    {/if}
  </nav>

  <div class="sidebar-footer">
    <button
      class="icon-btn"
      type="button"
      onclick={() => uiStore.toggleTheme()}
      aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
      title={theme === "dark" ? "Light theme" : "Dark theme"}
    >
      {#if theme === "dark"}
        <Sun size={16} aria-hidden="true" />
      {:else}
        <Moon size={16} aria-hidden="true" />
      {/if}
    </button>
    <span class="schema-badge">schema v{schemaVersion}</span>
  </div>
</aside>

<style>
  .sidebar {
    width: var(--sidebar-w);
    min-width: var(--sidebar-w);
    background: var(--surface);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    height: 100vh;
    overflow: hidden;
  }
  .sidebar-header {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    padding: 1rem 1rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  .brand-mark {
    width: 2rem;
    height: 2rem;
    border-radius: var(--radius-md);
    background: var(--primary);
    color: var(--on-primary);
    display: grid;
    place-items: center;
    font-weight: 700;
    font-size: 0.95rem;
    flex-shrink: 0;
  }
  .brand-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .sidebar-brand {
    font-size: 0.9rem;
    font-weight: 700;
    color: var(--text);
    letter-spacing: -0.01em;
  }
  .sidebar-sub {
    font-size: 0.6875rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .sidebar-search {
    position: relative;
    padding: 0.75rem 0.5rem 0.25rem;
  }
  :global(.search-icon) {
    position: absolute;
    left: 1.15rem;
    top: 50%;
    transform: translateY(-50%);
    color: var(--text-muted);
    pointer-events: none;
  }
  .search-input {
    width: 100%;
    padding: 0.5rem 0.625rem 0.5rem 2.1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface-2);
    color: var(--text);
    font-size: 0.8125rem;
  }
  .search-input:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 1px;
  }
  .sidebar-nav {
    padding: 0.25rem 0.5rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    flex: 1;
    overflow-y: auto;
  }
  .nav-group {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
  }
  .nav-group-label {
    padding: 0.375rem 0.625rem 0.25rem;
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .nav-item {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    width: 100%;
    padding: 0.45rem 0.625rem;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    cursor: pointer;
    font-family: inherit;
    text-align: left;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    transition: background 0.12s ease, color 0.12s ease;
  }
  .nav-item:hover {
    background: var(--hover);
    color: var(--text);
  }
  .nav-item--active {
    background: color-mix(in srgb, var(--primary) 12%, transparent);
    color: var(--primary);
    font-weight: 600;
    box-shadow: inset 3px 0 0 var(--primary);
  }
  .nav-label {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .nav-empty {
    padding: 0.75rem;
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }
  .sidebar-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.75rem 0.875rem;
    border-top: 1px solid var(--border);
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
  .schema-badge {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: ui-monospace, monospace;
  }
</style>
