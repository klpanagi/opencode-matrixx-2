/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { AssemblyConfigSchema } from "../../src/config/schema/assembly"

describe("AssemblyConfigSchema", () => {
  test("defaults enabled to true", () => {
    //#given / #when
    const config = AssemblyConfigSchema.parse({})
    //#then
    expect(config.enabled).toBe(true)
  })

  test("applies documented defaults", () => {
    //#given / #when
    const config = AssemblyConfigSchema.parse({})
    //#then
    expect(config.default_voters).toBe(3)
    expect(config.default_rounds).toBe(1)
    expect(config.max_rounds).toBe(2)
    expect(config.escalate_below).toBe(0.67)
    expect(config.timeout_ms).toBe(120_000)
    expect(config.total_timeout_ms).toBe(300_000)
    expect(config.max_concurrency).toBe(5)
    expect(config.require_distinct_providers).toBe(true)
    expect(config.read_only_voters).toBe(true)
  })

  test("can be explicitly disabled", () => {
    //#given / #when
    const config = AssemblyConfigSchema.parse({ enabled: false })
    //#then
    expect(config.enabled).toBe(false)
  })

  test("keeps providers and synthesizer optional so registration can gate on them", () => {
    //#given / #when
    const config = AssemblyConfigSchema.parse({})
    //#then
    expect(config.providers).toBeUndefined()
    expect(config.synthesizer).toBeUndefined()
  })

  test("rejects an out-of-range timeout", () => {
    //#given / #when / #then
    expect(() => AssemblyConfigSchema.parse({ timeout_ms: 1_000 })).toThrow()
  })

  test("defaults the cache to disabled with a ttl", () => {
    //#given / #when
    const config = AssemblyConfigSchema.parse({ cache: {} })
    //#then
    expect(config.cache?.enabled).toBe(false)
    expect(config.cache?.ttl_ms).toBe(300_000)
  })
})
