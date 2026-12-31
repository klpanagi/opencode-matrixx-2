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

  test("ProcessConfigSchema.parse does not materialize nested defaults", () => {
    //#given
    const raw = {}

    //#when
    const result = ProcessConfigSchema.parse(raw)

    //#then
    expect(result.definition_of_done).toBeUndefined()
    expect(result.verification_ledger).toBeUndefined()
    expect(result.verify_gate).toBeUndefined()
    expect(result.strict_gates).toBeUndefined()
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

    //#then only explicit leaves are kept and unprovided blocks stay absent
    expect(result.process?.definition_of_done?.require_lsp_clean).toBe(false)
    expect(result.process?.definition_of_done?.commands).toBeUndefined()
    expect(result.process?.strict_gates).toEqual({ seraph: false })
    expect(result.process?.verification_ledger).toBeUndefined()
  })

  test("MatrixxConfigSchema keeps partial strict_gates free of default materialization", () => {
    //#given a partial strict_gates block setting only smith
    const raw = {
      process: {
        strict_gates: { smith: false },
      },
    }

    //#when the full config schema parses it
    const result = MatrixxConfigSchema.parse(raw)

    //#then smith is preserved and seraph is not materialized
    expect(result.process?.strict_gates).toEqual({ smith: false })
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

  test("rejects blank definition_of_done command entries", () => {
    //#given a commands list containing an empty or whitespace-only entry
    const empty = ProcessConfigSchema.safeParse({ definition_of_done: { commands: ["bun run test", ""] } })
    const blank = MatrixxConfigSchema.safeParse({ process: { definition_of_done: { commands: ["   "] } } })
    //#when the schemas validate
    //#then both are rejected
    expect(empty.success).toBe(false)
    expect(blank.success).toBe(false)
  })
  test("rejects an empty definition_of_done commands list", () => {
    //#given a process config with an empty commands array
    const raw = { process: { definition_of_done: { commands: [] } } }

    //#when the full config schema parses it
    const result = MatrixxConfigSchema.safeParse(raw)

    //#then it is rejected at the commands path
    expect(result.success).toBe(false)
    if (!result.success) {
      const issue = result.error.issues.find(
        (i) => i.path.join(".") === "process.definition_of_done.commands",
      )
      expect(issue).toBeDefined()
    }
  })
})
