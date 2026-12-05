<script lang="ts">
  let {
    value = 0,
    onChange,
    label,
    min,
    max,
    step = 1,
    showSlider = false,
  }: {
    value?: number
    onChange?: (v: number) => void
    label: string
    min?: number
    max?: number
    step?: number
    showSlider?: boolean
  } = $props()

  // svelte-ignore state_referenced_locally (initial draft snapshot)
  let draft = $state(String(value ?? 0))
  let focused = $state(false)

  // Only mirror external value changes when the field is not being edited, so
  // async updates never clobber in-progress typing.
  $effect(() => {
    const next = String(value ?? 0)
    if (!focused) draft = next
  })

  function clamp(n: number): number {
    let v = n
    if (min !== undefined) v = Math.max(min, v)
    if (max !== undefined) v = Math.min(max, v)
    return v
  }

  function handleInput(e: Event) {
    const target = e.currentTarget as HTMLInputElement
    draft = target.value
    const parsed = Number.parseFloat(target.value)
    if (!Number.isFinite(parsed)) return
    if ((min !== undefined && parsed < min) || (max !== undefined && parsed > max)) {
      return
    }
    onChange?.(parsed)
  }

  function commit() {
    const parsed = Number.parseFloat(draft)
    if (!Number.isFinite(parsed)) {
      draft = String(value ?? 0)
      return
    }
    const next = clamp(parsed)
    draft = String(next)
    if (next !== value) onChange?.(next)
  }

  function handleSlider(e: Event) {
    const next = Number.parseFloat((e.currentTarget as HTMLInputElement).value)
    draft = String(next)
    onChange?.(next)
  }

  const canSlide = $derived(
    showSlider && min !== undefined && max !== undefined && max > min,
  )
</script>

<div class="number-editor">
  <input
    type="number"
    value={draft}
    oninput={handleInput}
    onchange={commit}
    onfocus={() => (focused = true)}
    onblur={() => {
      focused = false
      commit()
    }}
    min={min}
    max={max}
    step={step}
    class="number-input"
    aria-label={label}
  />
  {#if canSlide}
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      oninput={handleSlider}
      class="number-slider"
      aria-label={`${label} slider`}
    />
  {/if}
</div>

<style>
  .number-editor {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }
  .number-input {
    width: 7rem;
    padding: 0.4rem 0.5rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font-size: 0.8125rem;
    font-family: ui-monospace, monospace;
    text-align: right;
  }
  .number-input:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 1px;
  }
  .number-slider {
    flex: 1;
    max-width: 16rem;
    height: 4px;
    appearance: none;
    background: var(--surface-2);
    border-radius: 999px;
    cursor: pointer;
  }
  .number-slider::-webkit-slider-thumb {
    appearance: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--primary);
    cursor: pointer;
    border: 2px solid var(--surface);
    box-shadow: var(--shadow-sm);
  }
</style>
