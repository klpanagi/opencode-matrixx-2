import type { AssemblyConfig } from "../../config/schema/assembly"
import { DEFAULT_VOTERS } from "./constants"
import type { ProviderModel } from "./types"

/** Raised when assembly cannot run because of configuration or arguments. */
export class AssemblyConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "AssemblyConfigError"
  }
}

/** Parse a `providerID:modelID` reference. Model IDs may contain colons. */
export function parseModelRef(ref: string): ProviderModel {
  const trimmed = ref.trim()
  const index = trimmed.indexOf(":")
  if (index <= 0 || index === trimmed.length - 1) {
    throw new AssemblyConfigError(
      `Invalid model reference "${ref}". Expected "providerID:modelID".`,
    )
  }
  return { providerID: trimmed.slice(0, index), modelID: trimmed.slice(index + 1) }
}

export function formatModelRef(model: ProviderModel): string {
  return `${model.providerID}:${model.modelID}`
}

function dedupe(models: ProviderModel[]): ProviderModel[] {
  const seen = new Set<string>()
  const unique: ProviderModel[] = []
  for (const model of models) {
    const key = formatModelRef(model)
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(model)
  }
  return unique
}

/**
 * Resolve the voter models for a run.
 *
 * Config-only by design: overrides or `config.providers` must supply enough
 * models. `count` is a guarantee, never an upper bound — we throw instead of
 * silently running fewer voters than requested.
 */
export function selectProviders(
  count: number,
  modelsOverride: string[] | undefined,
  config: AssemblyConfig | undefined,
): ProviderModel[] {
  const source: ProviderModel[] =
    modelsOverride && modelsOverride.length > 0
      ? modelsOverride.map(parseModelRef)
      : (config?.providers ?? [])

  const unique = dedupe(source)

  if (unique.length === 0) {
    throw new AssemblyConfigError(
      "Assembly has no voter models configured. Set assembly.providers (at least 2 provider/model pairs) or pass `models`.",
    )
  }

  if (unique.length < count) {
    throw new AssemblyConfigError(
      `Assembly requested ${count} voters but only ${unique.length} distinct model(s) are available. Lower \`voters\` or configure more providers.`,
    )
  }

  if (config?.require_distinct_providers === false) {
    return unique.slice(0, count)
  }

  const selected: ProviderModel[] = []
  const usedProviders = new Set<string>()
  for (const model of unique) {
    if (selected.length >= count) break
    if (usedProviders.has(model.providerID)) continue
    selected.push(model)
    usedProviders.add(model.providerID)
  }

  if (selected.length < count) {
    throw new AssemblyConfigError(
      `Assembly requires ${count} voters from distinct providers but only ${selected.length} distinct provider(s) are configured. Add another provider or set assembly.require_distinct_providers to false.`,
    )
  }

  return selected
}

/** Resolve the synthesizer model: argument override, then config. */
export function selectSynthesizer(
  override: string | undefined,
  config: AssemblyConfig | undefined,
): ProviderModel {
  const configured = override ? parseModelRef(override) : config?.synthesizer
  if (!configured) {
    throw new AssemblyConfigError(
      "Assembly has no synthesizer configured. Set assembly.synthesizer (providerID/modelID) or pass `synthesizer`.",
    )
  }
  return configured
}

/**
 * Whether assembly has everything it needs to register and run.
 *
 * This must mirror runtime resolution, not just count configured entries: a
 * config with 2 providers and the default 3 voters must not register a tool
 * that throws on every default call. Duplicate providers are deduped and
 * distinct-provider requirements are checked here as well.
 */
export function isAssemblyReady(config: AssemblyConfig | undefined): boolean {
  if (config?.enabled === false || config?.synthesizer === undefined) return false
  try {
    selectProviders(config.default_voters ?? DEFAULT_VOTERS, undefined, config)
    return true
  } catch {
    return false
  }
}
