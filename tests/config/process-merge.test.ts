/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { MatrixxConfigSchema } from "../../src/config/schema"
import { mergeConfigs } from "../../src/plugin-config"

describe("mergeConfigs process deep merge", () => {
  test("preserves base definition_of_done while merging override strict_gates", () => {
    //#given base sets custom commands and require_lsp_clean false, override disables both gates
    const base = MatrixxConfigSchema.parse({
      process: {
        definition_of_done: {
          commands: ["bun run typecheck"],
          require_lsp_clean: false,
        },
      },
    })
    const override = MatrixxConfigSchema.parse({
      process: {
        strict_gates: { seraph: false, smith: false },
      },
    })

    //#when configs are merged
    const result = mergeConfigs(base, override)

    //#then base definition_of_done and override strict_gates both survive
    expect(result.process?.definition_of_done?.commands).toEqual(["bun run typecheck"])
    expect(result.process?.definition_of_done?.require_lsp_clean).toBe(false)
    expect(result.process?.strict_gates?.seraph).toBe(false)
    expect(result.process?.strict_gates?.smith).toBe(false)
  })

  test("preserves base definition_of_done when override sets a single gate", () => {
    //#given base sets require_lsp_clean false and override sets smith false
    const base = MatrixxConfigSchema.parse({
      process: {
        definition_of_done: { require_lsp_clean: false },
      },
    })
    const override = MatrixxConfigSchema.parse({
      process: {
        strict_gates: { smith: false },
      },
    })

    //#when configs are merged
    const result = mergeConfigs(base, override)

    //#then both nested process overrides survive and the unset gate stays absent
    expect(result.process?.definition_of_done?.require_lsp_clean).toBe(false)
    expect(result.process?.strict_gates?.smith).toBe(false)
    expect(result.process?.strict_gates?.seraph).toBeUndefined()
  })

  test("override wins when it explicitly sets the same leaf", () => {
    //#given base and override both set definition_of_done.require_lsp_clean
    const base = MatrixxConfigSchema.parse({
      process: {
        definition_of_done: { require_lsp_clean: false },
      },
    })
    const override = MatrixxConfigSchema.parse({
      process: {
        definition_of_done: { require_lsp_clean: true },
      },
    })

    //#when configs are merged
    const result = mergeConfigs(base, override)

    //#then the explicit override leaf wins
    expect(result.process?.definition_of_done?.require_lsp_clean).toBe(true)
  })
})
