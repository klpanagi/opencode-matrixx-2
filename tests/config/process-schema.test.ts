/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { MatrixxConfigSchema, ProcessConfigSchema, resolveProcessConfig } from "../../src/config/schema"

describe("process config schema", () => {
  test("resolveProcessConfig returns all defaults when input is absent", () => {
    //#given
    const input = undefined

    //#when
    const resolved = resolveProcessConfig(input)

    //#then
    expect(resolved).toEqual({
      definition_of_done: {
        commands: ["bun run test"],
        require_lsp_clean: true,
      },
      verification_ledger: { enabled: false },
      verify_gate: { required: false },
      strict_gates: { seraph: true, smith: true },
    })
  })

  test("resolveProcessConfig returns all defaults for an empty object", () => {
    //#given
    const input = {}

    //#when
    const resolved = resolveProcessConfig(input)

    //#then
    expect(resolved.definition_of_done.commands).toEqual(["bun run test"])
    expect(resolved.definition_of_done.require_lsp_clean).toBe(true)
    expect(resolved.verification_ledger.enabled).toBe(false)
    expect(resolved.verify_gate.required).toBe(false)
    expect(resolved.strict_gates).toEqual({ seraph: true, smith: true })
  })

  test("resolveProcessConfig merges partial nested input with defaults", () => {
    //#given
    const input = {
      definition_of_done: { commands: ["bun run build", "bun run test"] },
      strict_gates: { smith: false },
    }

    //#when
    const resolved = resolveProcessConfig(input)

    //#then
    expect(resolved.definition_of_done.commands).toEqual(["bun run build", "bun run test"])
    expect(resolved.definition_of_done.require_lsp_clean).toBe(true)
    expect(resolved.strict_gates).toEqual({ seraph: true, smith: false })
    expect(resolved.verification_ledger.enabled).toBe(false)
    expect(resolved.verify_gate.required).toBe(false)
  })

  test("resolveProcessConfig honors explicit opt-in verification flags", () => {
    //#given
    const input = {
      verification_ledger: { enabled: true },
      verify_gate: { required: true },
    }

    //#when
    const resolved = resolveProcessConfig(input)

    //#then
    expect(resolved.verification_ledger.enabled).toBe(true)
    expect(resolved.verify_gate.required).toBe(true)
  })

  test("ProcessConfigSchema.parse resolves nested defaults", () => {
    //#given
    const raw = {}

    //#when
    const result = ProcessConfigSchema.parse(raw)

    //#then
    expect(result.definition_of_done.commands).toEqual(["bun run test"])
    expect(result.definition_of_done.require_lsp_clean).toBe(true)
    expect(result.verification_ledger.enabled).toBe(false)
    expect(result.verify_gate.required).toBe(false)
    expect(result.strict_gates.seraph).toBe(true)
    expect(result.strict_gates.smith).toBe(true)
  })

  test("MatrixxConfigSchema accepts an absent process block", () => {
    //#given
    const raw = {}

    //#when
    const result = MatrixxConfigSchema.parse(raw)

    //#then
    expect(result.process).toBeUndefined()
  })

  test("MatrixxConfigSchema accepts a partial process block", () => {
    //#given
    const raw = {
      process: {
        definition_of_done: { require_lsp_clean: false },
        strict_gates: { seraph: false },
      },
    }

    //#when
    const result = MatrixxConfigSchema.parse(raw)

    //#then
    expect(result.process?.definition_of_done.require_lsp_clean).toBe(false)
    expect(result.process?.definition_of_done.commands).toEqual(["bun run test"])
    expect(result.process?.strict_gates).toEqual({ seraph: false, smith: true })
    expect(result.process?.verification_ledger.enabled).toBe(false)
  })

  test("rejects invalid types with a ZodError", () => {
    //#given
    const raw = { process: { strict_gates: { seraph: "yes" } } }

    //#when
    const result = MatrixxConfigSchema.safeParse(raw)

    //#then
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(["process", "strict_gates", "seraph"])
    }
  })

  test("rejects commands that are not a string array", () => {
    //#given
    const raw = { definition_of_done: { commands: "bun run test" } }

    //#when
    const result = ProcessConfigSchema.safeParse(raw)

    //#then
    expect(result.success).toBe(false)
  })
})
