/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { AssemblyConfigSchema } from "../../../src/config/schema/assembly"
import {
  AssemblyConfigError,
  isAssemblyReady,
  parseModelRef,
  selectProviders,
  selectSynthesizer,
} from "../../../src/tools/assembly/provider-selector"

const PROVIDERS = [
  { providerID: "anthropic", modelID: "claude" },
  { providerID: "openai", modelID: "gpt" },
]

function config(overrides: Record<string, unknown> = {}) {
  return AssemblyConfigSchema.parse({ providers: PROVIDERS, synthesizer: PROVIDERS[0], default_voters: 2, ...overrides })
}

describe("parseModelRef", () => {
  test("splits provider and model, preserving colons in the model", () => {
    //#given
    const ref = "openrouter:anthropic/claude:latest"
    //#when
    const parsed = parseModelRef(ref)
    //#then
    expect(parsed).toEqual({ providerID: "openrouter", modelID: "anthropic/claude:latest" })
  })

  test("rejects references without a provider", () => {
    //#given / #when / #then
    expect(() => parseModelRef("just-a-model")).toThrow(AssemblyConfigError)
  })
})

describe("selectProviders", () => {
  test("returns the requested number from distinct providers", () => {
    //#given
    const cfg = config()
    //#when
    const selected = selectProviders(2, undefined, cfg)
    //#then
    expect(selected).toEqual(PROVIDERS)
  })

  test("throws when fewer models than requested", () => {
    //#given
    const cfg = config()
    //#when / #then
    expect(() => selectProviders(3, undefined, cfg)).toThrow(/only 2 distinct model/)
  })

  test("throws when distinct providers cannot satisfy the count", () => {
    //#given
    const cfg = config({
      providers: [
        { providerID: "anthropic", modelID: "a" },
        { providerID: "anthropic", modelID: "b" },
      ],
    })
    //#when / #then
    expect(() => selectProviders(2, undefined, cfg)).toThrow(/distinct provider/)
  })

  test("allows same-provider voters when distinct providers are disabled", () => {
    //#given
    const cfg = config({
      require_distinct_providers: false,
      providers: [
        { providerID: "anthropic", modelID: "a" },
        { providerID: "anthropic", modelID: "b" },
      ],
    })
    //#when
    const selected = selectProviders(2, undefined, cfg)
    //#then
    expect(selected.map((m) => m.modelID)).toEqual(["a", "b"])
  })

  test("throws when no providers are configured", () => {
    //#given
    const cfg = AssemblyConfigSchema.parse({})
    //#when / #then
    expect(() => selectProviders(2, undefined, cfg)).toThrow(/no voter models/)
  })

  test("uses model overrides when supplied", () => {
    //#given
    const cfg = config()
    //#when
    const selected = selectProviders(2, ["x:m1", "y:m2"], cfg)
    //#then
    expect(selected).toEqual([
      { providerID: "x", modelID: "m1" },
      { providerID: "y", modelID: "m2" },
    ])
  })
})

describe("selectSynthesizer", () => {
  test("returns the configured synthesizer", () => {
    //#given / #when
    const synthesizer = selectSynthesizer(undefined, config())
    //#then
    expect(synthesizer).toEqual(PROVIDERS[0])
  })

  test("argument override wins over config", () => {
    //#given / #when
    const synthesizer = selectSynthesizer("z:model", config())
    //#then
    expect(synthesizer).toEqual({ providerID: "z", modelID: "model" })
  })

  test("throws when nothing is configured", () => {
    //#given
    const cfg = AssemblyConfigSchema.parse({})
    //#when / #then
    expect(() => selectSynthesizer(undefined, cfg)).toThrow(AssemblyConfigError)
  })
})

describe("isAssemblyReady", () => {
  test("true when enabled with providers and synthesizer", () => {
    expect(isAssemblyReady(config())).toBe(true)
  })

  test("false when disabled", () => {
    expect(isAssemblyReady(config({ enabled: false }))).toBe(false)
  })

  test("false when providers are missing", () => {
    expect(isAssemblyReady(AssemblyConfigSchema.parse({ synthesizer: PROVIDERS[0] }))).toBe(false)
  })

  test("false when synthesizer is missing", () => {
    expect(isAssemblyReady(AssemblyConfigSchema.parse({ providers: PROVIDERS }))).toBe(false)
  })

  test("false when default_voters cannot be satisfied by the configured providers", () => {
    //#given 2 providers but the default 3 voters
    const cfg = AssemblyConfigSchema.parse({ providers: PROVIDERS, synthesizer: PROVIDERS[0] })
    //#when / #then
    expect(isAssemblyReady(cfg)).toBe(false)
  })

  test("false when duplicate providers pass the count but fail distinctness", () => {
    //#given
    const cfg = AssemblyConfigSchema.parse({
      providers: [
        { providerID: "anthropic", modelID: "a" },
        { providerID: "anthropic", modelID: "b" },
      ],
      synthesizer: PROVIDERS[0],
      default_voters: 2,
    })
    //#when / #then
    expect(isAssemblyReady(cfg)).toBe(false)
  })

  test("true for same-provider voters when distinct providers are disabled", () => {
    //#given
    const cfg = AssemblyConfigSchema.parse({
      providers: [
        { providerID: "anthropic", modelID: "a" },
        { providerID: "anthropic", modelID: "b" },
      ],
      synthesizer: PROVIDERS[0],
      default_voters: 2,
      require_distinct_providers: false,
    })
    //#when / #then
    expect(isAssemblyReady(cfg)).toBe(true)
  })
})
