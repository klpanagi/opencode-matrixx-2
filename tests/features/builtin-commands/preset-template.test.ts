import { describe, expect, test } from "bun:test"
import { PRESET_TEMPLATE } from "../../../src/features/builtin-commands/templates/preset"

describe("PRESET_TEMPLATE interactive selection", () => {
  test("routes a bare /preset through the native question tool", () => {
    //#given the preset command template
    //#when inspecting the no-argument guidance
    //#then it instructs the agent to present an interactive picker via the question tool
    expect(PRESET_TEMPLATE).toContain("question")
    expect(PRESET_TEMPLATE.toLowerCase()).toContain("select")
  })

  test("lists presets before asking so the picker options are populated", () => {
    //#given the preset command template
    //#when the user gives no preset name
    //#then the template tells the agent to resolve the available presets first
    expect(PRESET_TEMPLATE).toContain('action: "list"')
  })

  test("still documents the preset tool actions", () => {
    //#given the preset command template
    //#when reviewing the documented actions
    //#then list, show, and set remain documented
    expect(PRESET_TEMPLATE).toContain('action: "list"')
    expect(PRESET_TEMPLATE).toContain('action: "show"')
    expect(PRESET_TEMPLATE).toContain('action: "set"')
  })
})
