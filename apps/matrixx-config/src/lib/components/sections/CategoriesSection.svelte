<script lang="ts">
  import { ChevronDown, RotateCcw } from "lucide-svelte"
  import { configStore } from "$lib/store/config-store"
  import type { CategoryConfig } from "$lib/types"
  import FieldEditor from "$lib/components/config/FieldEditor.svelte"
  import StringEditor from "$lib/components/config/StringEditor.svelte"
  import BooleanEditor from "$lib/components/config/BooleanEditor.svelte"
  import NumberEditor from "$lib/components/config/NumberEditor.svelte"
  import ArrayEditor from "$lib/components/config/ArrayEditor.svelte"
  import PermissionsEditor from "$lib/components/config/PermissionsEditor.svelte"

  const BUILTIN_CATEGORIES = [
    "construct",
    "source",
    "rabbit-hole",
    "glitch",
    "bullet-time",
    "blue-pill",
    "the-one",
    "transmission",
  ] as const

  let config = $state(configStore.getSnapshot())
  configStore.subscribe((v) => (config = v))
  let expanded = $state<Set<string>>(new Set())
  let newCategory = $state("")
  let extraCategories = $state<string[]>([])

  const categoryNames = $derived([
    ...new Set([
      ...BUILTIN_CATEGORIES,
      ...Object.keys(config.categories ?? {}),
      ...extraCategories,
    ]),
  ])

  function addCategory() {
    const name = newCategory.trim()
    if (!name) return
    if (!extraCategories.includes(name)) {
      extraCategories = [...extraCategories, name]
    }
    const next = new Set(expanded)
    next.add(name)
    expanded = next
    newCategory = ""
  }

  function toggle(name: string) {
    const next = new Set(expanded)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    expanded = next
  }

  function getCategoryConfig(name: string): CategoryConfig {
    return config.categories?.[name] ?? {}
  }

  function updateCategory(name: string, patch: Partial<CategoryConfig>) {
    configStore.updateConfig((c) => {
      const current = { ...(c.categories?.[name] ?? {}) }
      for (const [key, value] of Object.entries(patch)) {
        if (value === undefined) delete current[key as keyof CategoryConfig]
        else (current as Record<string, unknown>)[key] = value
      }
      const categories = { ...(c.categories ?? {}) }
      if (Object.keys(current).length === 0) delete categories[name]
      else categories[name] = current
      return {
        ...c,
        categories: Object.keys(categories).length > 0 ? categories : undefined,
      }
    })
  }

  function clearCategory(name: string) {
    configStore.updateConfig((c) => {
      const next = { ...(c.categories ?? {}) }
      delete next[name]
      return { ...c, categories: next }
    })
  }

  function overrideCount(cat: CategoryConfig): number {
    return Object.values(cat).filter((v) => v !== undefined).length
  }
</script>

<div class="section">
  <header class="section-head">
    <h2>Categories</h2>
    <p>Model and behaviour overrides for the eight task-delegation categories.</p>
  </header>

  <div class="add-row">
    <input
      class="search-input"
      bind:value={newCategory}
      placeholder="Add a category override…"
      aria-label="New category name"
    />
    <button class="add-btn" type="button" onclick={addCategory} disabled={!newCategory.trim()}>
      Add category
    </button>
  </div>
  <div class="category-list">
    {#each categoryNames as name}
      {@const cat = getCategoryConfig(name)}
      {@const isExpanded = expanded.has(name)}
      {@const count = overrideCount(cat)}
      <div class="category-card">
        <button class="category-header" type="button" onclick={() => toggle(name)} aria-expanded={isExpanded}>
          <span class="left">
            <span class="chevron" class:chevron--open={isExpanded}><ChevronDown size={15} aria-hidden="true" /></span>
            <span class="category-name">{name}</span>
            {#if cat.model}<span class="tag tag--model">{cat.model}</span>{/if}
            {#if count > 0}<span class="tag">{count} override{count === 1 ? "" : "s"}</span>{/if}
            {#if cat.disabled}<span class="tag tag--danger">Disabled</span>{/if}
            {#if cat.is_unstable_agent}<span class="tag tag--warn">Unstable</span>{/if}
          </span>
        </button>
        {#if isExpanded}
          <div class="category-body">
            <div class="body-toolbar">
              <span class="body-hint">Applies to every agent using the “{name}” category.</span>
              {#if count > 0}
                <button class="clear-btn" type="button" onclick={() => clearCategory(name)}>
                  <RotateCcw size={13} aria-hidden="true" /> Clear overrides
                </button>
              {/if}
            </div>

            <FieldEditor label="Description" description="Shown in the task delegation prompt">
              <StringEditor value={cat.description ?? ""} onChange={(v) => updateCategory(name, { description: v || undefined })} label="Description" multiline />
            </FieldEditor>

            <div class="two-col">
              <FieldEditor label="Model" description="Provider/model override">
                <StringEditor value={cat.model ?? ""} onChange={(v) => updateCategory(name, { model: v || undefined })} label="Model" placeholder="provider/model" monospace />
              </FieldEditor>
              <FieldEditor label="Variant" description="Provider-specific variant">
                <StringEditor value={cat.variant ?? ""} onChange={(v) => updateCategory(name, { variant: v || undefined })} label="Variant" placeholder="e.g. high" monospace />
              </FieldEditor>
            </div>

            <FieldEditor label="Fallback models" description="Ordered fallbacks when the primary model fails">
              <ArrayEditor
                value={Array.isArray(cat.fallback_models) ? cat.fallback_models : cat.fallback_models ? [cat.fallback_models] : []}
                onChange={(v) => updateCategory(name, { fallback_models: v.length > 0 ? v : undefined })}
                label="Fallback models"
                placeholder="provider/model…"
              />
            </FieldEditor>

            <FieldEditor label="Complexity downgrades" description="JSON map of complexity level (1-5) to model" advanced>
              <StringEditor
                value={cat.complexity_downgrades ? JSON.stringify(cat.complexity_downgrades, null, 2) : ""}
                onChange={(v) => {
                  if (!v.trim()) { updateCategory(name, { complexity_downgrades: undefined }); return }
                  try { updateCategory(name, { complexity_downgrades: JSON.parse(v) }) } catch { /* keep draft */ }
                }}
                label="Downgrades JSON"
                multiline
                monospace
              />
            </FieldEditor>

            <FieldEditor label="System prompt" description="Replace the category system prompt" advanced>
              <StringEditor value={cat.system ?? ""} onChange={(v) => updateCategory(name, { system: v || undefined })} label="System prompt" multiline monospace />
            </FieldEditor>

            <FieldEditor label="System append" description="Append to the system prompt. Supports file:// URIs" advanced>
              <StringEditor value={cat.system_append ?? ""} onChange={(v) => updateCategory(name, { system_append: v || undefined })} label="System append" multiline monospace />
            </FieldEditor>

            <div class="two-col">
              <FieldEditor label="Steps" description="Max agentic steps" advanced>
                <NumberEditor value={cat.steps ?? 1} onChange={(v) => updateCategory(name, { steps: v })} label="Steps" min={1} max={1000} step={1} />
              </FieldEditor>
              <FieldEditor label="Disabled" description="Exclude from task delegation">
                <BooleanEditor value={cat.disabled ?? false} onChange={(v) => updateCategory(name, { disabled: v || undefined })} label="Disable category" />
              </FieldEditor>
            </div>

            <FieldEditor label="Unstable agent" description="Force background mode for monitoring" advanced>
              <BooleanEditor value={cat.is_unstable_agent ?? false} onChange={(v) => updateCategory(name, { is_unstable_agent: v || undefined })} label="Unstable agent" />
            </FieldEditor>

            <FieldEditor label="Permissions" description="Ordered allow / ask / deny rules" advanced>
              <PermissionsEditor value={cat.permissions} onChange={(v) => updateCategory(name, { permissions: v.length > 0 ? v : undefined })} label="Category permissions" />
            </FieldEditor>

            <FieldEditor label="Request options (JSON)" description="Provider request settings, headers and body" advanced>
              <StringEditor
                value={cat.request ? JSON.stringify(cat.request, null, 2) : ""}
                onChange={(v) => {
                  if (!v.trim()) { updateCategory(name, { request: undefined }); return }
                  try { updateCategory(name, { request: JSON.parse(v) }) } catch { /* keep draft */ }
                }}
                label="Request options"
                multiline
                monospace
              />
            </FieldEditor>
          </div>
        {/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .section { max-width: 52rem; }
  .section-head { margin-bottom: 1rem; }
  .section-head h2 { margin: 0; font-size: 1.25rem; font-weight: 700; color: var(--text); }
  .section-head p { margin: 0.2rem 0 0; font-size: 0.8125rem; color: var(--text-secondary); }
  .add-row { display: flex; gap: 0.5rem; margin-bottom: 0.75rem; }
  .search-input { flex: 1; max-width: 18rem; padding: 0.4rem 0.55rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); font-size: 0.8125rem; }
  .add-btn { padding: 0.4rem 0.7rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--primary); font-size: 0.8125rem; cursor: pointer; }
  .add-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .category-list { display: flex; flex-direction: column; gap: 0.5rem; }
  .category-card { border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); overflow: hidden; }
  .category-header { display: flex; align-items: center; width: 100%; padding: 0.6rem 0.75rem; border: none; background: none; cursor: pointer; font-family: inherit; text-align: left; }
  .category-header:hover { background: var(--hover); }
  .left { display: flex; align-items: center; gap: 0.5rem; }
  .chevron { display: inline-flex; color: var(--text-muted); transition: transform 0.15s ease; }
  .chevron:not(.chevron--open) { transform: rotate(-90deg); }
  .category-name { font-size: 0.875rem; font-weight: 600; color: var(--text); }
  .tag {
    padding: 0.1rem 0.4rem;
    border-radius: 999px;
    background: var(--bg-subtle);
    border: 1px solid var(--border);
    font-size: 0.625rem;
    color: var(--text-secondary);
    font-family: ui-monospace, monospace;
  }
  .tag--model { color: var(--primary); border-color: var(--border-accent); }
  .tag--danger { color: var(--danger); background: var(--danger-soft); border-color: transparent; }
  .tag--warn { color: var(--warning); background: var(--warning-soft); border-color: transparent; }
  .category-body { padding: 0.75rem; border-top: 1px solid var(--border); background: var(--bg-subtle); }
  .body-toolbar { display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.5rem; }
  .body-hint { font-size: 0.6875rem; color: var(--text-muted); }
  .clear-btn {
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
  .clear-btn:hover { color: var(--danger); border-color: var(--danger); }
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
  @media (max-width: 720px) { .two-col { grid-template-columns: 1fr; } }
</style>
