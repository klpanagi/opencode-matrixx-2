<script lang="ts">
  import { configStore } from "$lib/store/config-store"
  import FieldEditor from "$lib/components/config/FieldEditor.svelte"
  import StringEditor from "$lib/components/config/StringEditor.svelte"
  import ArrayEditor from "$lib/components/config/ArrayEditor.svelte"

  let config = $state(configStore.getSnapshot())
  configStore.subscribe((v) => (config = v))

  function skillsObj(): Record<string, unknown> {
    const s = config.skills
    if (s && !Array.isArray(s)) return s as Record<string, unknown>
    return {}
  }

  function isArrayForm(): boolean {
    return Array.isArray(config.skills)
  }
</script>

<div class="section">
  <h2 class="section-title">Skills</h2>
  <p class="section-desc">Enable or disable built-in skills, add skill sources, and define custom skills.</p>

  {#if isArrayForm()}
    <FieldEditor label="Skills (shorthand array)" description="Shorthand list of skill names to enable.">
      <ArrayEditor
        value={config.skills as string[]}
        onChange={(v) => configStore.updateConfig((c) => ({ ...c, skills: v.length > 0 ? v : undefined }))}
        label="Skills"
        placeholder="Skill name…"
      />
    </FieldEditor>
    <button
      class="add-btn"
      type="button"
      onclick={() => configStore.updateConfig((c) => ({ ...c, skills: { enable: [...(c.skills as string[] ?? [])] } }))}
    >
      Switch to object form
    </button>
  {:else}
    <FieldEditor label="Enable" description="Skill names to force-enable.">
      <ArrayEditor
        value={(skillsObj().enable as string[]) ?? []}
        onChange={(v) => configStore.updateConfig((c) => ({ ...c, skills: { ...((c.skills as object) ?? {}), enable: v.length > 0 ? v : undefined } }))}
        label="Enable"
        placeholder="Skill…"
      />
    </FieldEditor>
    <FieldEditor label="Disable" description="Skill names to force-disable.">
      <ArrayEditor
        value={(skillsObj().disable as string[]) ?? []}
        onChange={(v) => configStore.updateConfig((c) => ({ ...c, skills: { ...((c.skills as object) ?? {}), disable: v.length > 0 ? v : undefined } }))}
        label="Disable"
        placeholder="Skill…"
      />
    </FieldEditor>
    <FieldEditor label="Sources" description="Paths or URLs to load additional skills from." advanced>
      <ArrayEditor
        value={((skillsObj().sources as Array<string | { path: string }>) ?? []).map((s) => (typeof s === "string" ? s : s.path))}
        onChange={(v) => configStore.updateConfig((c) => ({ ...c, skills: { ...((c.skills as object) ?? {}), sources: v.length > 0 ? v : undefined } }))}
        label="Sources"
        placeholder="Path or URL…"
      />
    </FieldEditor>
    <FieldEditor label="Custom Skill Definitions (JSON)" description="Named skill entries or extra config beyond enable/disable/sources." advanced>
      <StringEditor
        value={(() => {
          const o = { ...skillsObj() }
          delete o.enable
          delete o.disable
          delete o.sources
          return Object.keys(o).length > 0 ? JSON.stringify(o, null, 2) : ""
        })()}
        onChange={(v) => {
          const base = skillsObj()
          if (!v.trim()) {
            const next: Record<string, unknown> = {}
            if (base.enable) next.enable = base.enable
            if (base.disable) next.disable = base.disable
            if (base.sources) next.sources = base.sources
            configStore.updateConfig((c) => ({ ...c, skills: next }))
            return
          }
          try {
            const parsed = JSON.parse(v) as Record<string, unknown>
            configStore.updateConfig((c) => ({ ...c, skills: { ...base, ...parsed } }))
          } catch { /* keep draft */ }
        }}
        label="Custom skills JSON"
        multiline
        monospace
      />
    </FieldEditor>
  {/if}
</div>

<style>
  .section { max-width: 48rem; }
  .section-title { font-size: 1.25rem; font-weight: 700; margin: 0 0 0.25rem; }
  .section-desc { font-size: 0.875rem; color: var(--color-text-secondary); margin: 0 0 1rem; }
  .add-btn { font-size: 0.75rem; padding: 0.375rem 0.625rem; border: 1px solid var(--color-border); border-radius: 0.375rem; color: var(--color-accent); background: transparent; cursor: pointer; }
</style>
