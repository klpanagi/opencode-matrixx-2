<script lang="ts">
  import { CheckCircle2, FileJson, History, ShieldCheck, TriangleAlert } from "lucide-svelte"
  import { configStore } from "$lib/store/config-store"
  import { SECTIONS, uiStore } from "$lib/store/ui-store"
  import type { SectionId } from "$lib/types"
  import ActivePresetOverview from "$lib/components/presets/ActivePresetOverview.svelte"
  import CoreSection from "$lib/components/sections/CoreSection.svelte"
  import ModelsSection from "$lib/components/sections/ModelsSection.svelte"
  import AgentsSection from "$lib/components/sections/AgentsSection.svelte"
  import CategoriesSection from "$lib/components/sections/CategoriesSection.svelte"
  import TasksSection from "$lib/components/sections/TasksSection.svelte"
  import FeaturesSection from "$lib/components/sections/FeaturesSection.svelte"
  import BackgroundSection from "$lib/components/sections/BackgroundSection.svelte"
  import SecuritySection from "$lib/components/sections/SecuritySection.svelte"
  import DcpSection from "$lib/components/sections/DcpSection.svelte"
  import ContextModeSection from "$lib/components/sections/ContextModeSection.svelte"
  import KnowledgeSection from "$lib/components/sections/KnowledgeSection.svelte"
  import SkillsSection from "$lib/components/sections/SkillsSection.svelte"
  import AdvancedSection from "$lib/components/sections/AdvancedSection.svelte"

  let activeSection = $state<SectionId>("dashboard")
  let loading = $state(false)
  let error = $state<string | null>(null)
  let path = $state("")
  let exists = $state(false)
  let savedAt = $state<string | null>(null)
  let issueCount = $state(0)
  let backupCount = $state(0)
  let source = $state("browser")

  uiStore.activeSection.subscribe((v) => (activeSection = v))
  configStore.loading.subscribe((v) => (loading = v))
  configStore.error.subscribe((v) => (error = v))
  configStore.path.subscribe((v) => (path = v))
  configStore.exists.subscribe((v) => (exists = v))
  configStore.savedAt.subscribe((v) => (savedAt = v))
  configStore.validation.subscribe((v) => (issueCount = v.errors.length))
  configStore.backups.subscribe((v) => (backupCount = v.length))
  configStore.source.subscribe((v) => (source = v))

  const sourceLabel = $derived(
    source === "tauri"
      ? "Tauri / disk"
      : source === "fetch"
        ? "Fetched file"
        : source === "browser"
          ? "Browser preview"
          : "Unavailable",
  )
  const sourceDetail = $derived(
    source === "tauri"
      ? "Changes are written via Rust commands"
      : source === "browser"
        ? "Read-only: defaults held in memory"
        : source === "fetch"
          ? "Read from a fetch endpoint"
          : "Config could not be loaded",
  )

  const navSections = SECTIONS.filter((s) => s.id !== "dashboard")

  function middleEllipsis(value: string, max = 32): string {
    if (value.length <= max) return value
    const keep = Math.floor((max - 1) / 2)
    return `${value.slice(0, keep)}…${value.slice(-keep)}`
  }
</script>

<div class="page">
  {#if error}
    <div class="banner banner--error" role="alert">
      <TriangleAlert size={16} aria-hidden="true" />
      <span>{error}</span>
    </div>
  {/if}

  {#if loading && !path}
    <div class="loading">Loading configuration…</div>
  {/if}

  {#if activeSection === "dashboard"}
    <section class="overview">
      <div class="stat-grid">
        <div class="stat">
          <div class="stat-icon"><FileJson size={18} aria-hidden="true" /></div>
          <div class="stat-body">
            <span class="stat-label">Config file</span>
            <code class="stat-value mono" title={path}>{path ? middleEllipsis(path) : "resolving…"}</code>
            <span class="stat-sub">{exists ? "Existing file" : "Will be created on save"}</span>
          </div>
        </div>

        <div class="stat">
          <div class="stat-icon" class:stat-icon--ok={issueCount === 0} class:stat-icon--error={issueCount > 0}>
            {#if issueCount === 0}<ShieldCheck size={18} aria-hidden="true" />{:else}<TriangleAlert size={18} aria-hidden="true" />{/if}
          </div>
          <div class="stat-body">
            <span class="stat-label">Validation</span>
            <span class="stat-value">{issueCount === 0 ? "No issues" : `${issueCount} issue${issueCount === 1 ? "" : "s"}`}</span>
            <span class="stat-sub">Against matrixx schema v{configStore.schemaVersion}</span>
          </div>
        </div>

        <div class="stat">
          <div class="stat-icon"><History size={18} aria-hidden="true" /></div>
          <div class="stat-body">
            <span class="stat-label">Backups</span>
            <span class="stat-value">{backupCount} retained</span>
            <span class="stat-sub">{savedAt ? `Saved ${new Date(savedAt).toLocaleTimeString()}` : "Created on each save"}</span>
          </div>
        </div>

        <div class="stat">
          <div class="stat-icon stat-icon--ok"><CheckCircle2 size={18} aria-hidden="true" /></div>
          <div class="stat-body">
            <span class="stat-label">Data source</span>
            <span class="stat-value">{sourceLabel}</span>
            <span class="stat-sub">{sourceDetail}</span>
          </div>
        </div>
      </div>

      <ActivePresetOverview />

      <div class="section-links">
        <h3>Configure</h3>
        <div class="link-grid">
          {#each navSections as section}
            <button class="link-card" type="button" onclick={() => uiStore.navigate(section.id)}>
              <span class="link-title">{section.label}</span>
              <span class="link-desc">{section.description}</span>
            </button>
          {/each}
        </div>
      </div>
    </section>
  {:else if activeSection === "core"}
    <CoreSection />
  {:else if activeSection === "models"}
    <ModelsSection />
  {:else if activeSection === "agents"}
    <AgentsSection />
  {:else if activeSection === "categories"}
    <CategoriesSection />
  {:else if activeSection === "tasks"}
    <TasksSection />
  {:else if activeSection === "features"}
    <FeaturesSection />
  {:else if activeSection === "background"}
    <BackgroundSection />
  {:else if activeSection === "security"}
    <SecuritySection />
  {:else if activeSection === "dcp"}
    <DcpSection />
  {:else if activeSection === "context-mode"}
    <ContextModeSection />
  {:else if activeSection === "knowledge"}
    <KnowledgeSection />
  {:else if activeSection === "skills"}
    <SkillsSection />
  {:else if activeSection === "advanced"}
    <AdvancedSection />
  {/if}
</div>

<style>
  .page {
    max-width: 60rem;
    margin: 0 auto;
  }
  .banner {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.625rem 0.875rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    margin-bottom: 1rem;
  }
  .banner--error {
    background: var(--danger-soft);
    color: var(--danger);
    border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
  }
  .loading {
    padding: 2rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.875rem;
  }
  .stat-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
    gap: 0.75rem;
    margin-bottom: 1.75rem;
  }
  .stat {
    display: flex;
    gap: 0.75rem;
    padding: 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    box-shadow: var(--shadow-sm);
  }
  .stat-icon {
    width: 2.25rem;
    height: 2.25rem;
    border-radius: var(--radius-md);
    display: grid;
    place-items: center;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    flex-shrink: 0;
  }
  .stat-icon--ok {
    background: var(--success-soft);
    color: var(--success);
  }
  .stat-icon--error {
    background: var(--danger-soft);
    color: var(--danger);
  }
  .stat-body {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    min-width: 0;
  }
  .stat-label {
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--text-muted);
    font-weight: 600;
  }
  .stat-value {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .stat-value.mono {
    font-family: ui-monospace, monospace;
    font-size: 0.75rem;
    max-width: 100%;
  }
  .stat-sub {
    font-size: 0.75rem;
    color: var(--text-muted);
  }
  .section-links h3 {
    font-size: 0.9375rem;
    font-weight: 600;
    margin: 0 0 0.625rem;
    color: var(--text);
  }
  .link-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
    gap: 0.75rem;
  }
  .link-card {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-height: 4.25rem;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    text-align: left;
    cursor: pointer;
    font-family: inherit;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .link-card:hover {
    border-color: var(--border-accent);
    box-shadow: var(--shadow-sm);
  }
  .link-title {
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text);
  }
  .link-desc {
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.4;
  }
</style>
