/// <reference types="bun-types" />
import { afterEach, describe, expect, test } from "bun:test"
import {
  getActiveProcessConfig,
  resetActiveProcessConfig,
  resolveActiveProcessConfig,
  setActiveProcessConfig,
} from "../../../src/features/process-contract"

describe("process-contract active process config", () => {
  afterEach(() => {
    resetActiveProcessConfig()
  })

  test("starts unset", () => {
    //#given a fresh module state
    //#when reading the active process config
    const active = getActiveProcessConfig()

    //#then it is undefined
    expect(active).toBeUndefined()
  })

  test("round-trips a configured process", () => {
    //#given a process config input
    const process = { definition_of_done: { commands: ["bun run active-test"] } }

    //#when setting and reading it back
    setActiveProcessConfig(process)
    const active = getActiveProcessConfig()

    //#then the same config is returned
    expect(active).toEqual(process)
  })

  test("round-trips an explicit null", () => {
    //#given a configured process
    setActiveProcessConfig({ definition_of_done: { commands: ["custom"] } })

    //#when overriding with explicit null
    setActiveProcessConfig(null)
    const active = getActiveProcessConfig()

    //#then null is preserved rather than undefined
    expect(active).toBeNull()
  })

  test("reset returns the state to undefined", () => {
    //#given a configured process
    setActiveProcessConfig({ definition_of_done: { commands: ["custom"] } })

    //#when resetting
    resetActiveProcessConfig()
    const active = getActiveProcessConfig()

    //#then it is undefined again
    expect(active).toBeUndefined()
  })
})

describe("resolveActiveProcessConfig", () => {
  afterEach(() => {
    resetActiveProcessConfig()
  })

  test("falls back to the active config when process is undefined", () => {
    //#given an active process config
    const active = { definition_of_done: { commands: ["bun run active"] } }
    setActiveProcessConfig(active)

    //#when resolving an omitted process argument
    const resolved = resolveActiveProcessConfig()

    //#then the active config is returned
    expect(resolved).toBe(active)
  })

  test("returns undefined when process is omitted and no active config is set", () => {
    //#given no active process config
    //#when resolving an omitted process argument
    const resolved = resolveActiveProcessConfig(undefined)

    //#then undefined signals built-in schema defaults
    expect(resolved).toBeUndefined()
  })

  test("preserves an explicit null even when an active config is set", () => {
    //#given an active process config
    setActiveProcessConfig({ definition_of_done: { commands: ["bun run active"] } })

    //#when resolving explicit null
    const resolved = resolveActiveProcessConfig(null)

    //#then null is preserved so defaults apply
    expect(resolved).toBeNull()
  })

  test("returns an explicit value even when an active config is set", () => {
    //#given an active process config
    setActiveProcessConfig({ definition_of_done: { commands: ["bun run active"] } })
    const explicit = { definition_of_done: { commands: ["bun run explicit"] } }

    //#when resolving the explicit value
    const resolved = resolveActiveProcessConfig(explicit)

    //#then the explicit value wins
    expect(resolved).toBe(explicit)
  })
})
