/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import type { V2ToolEditor, V2ToolInfo } from "../../../src/plugin/tool/context"
import {
  extendSubagentInputSchema,
  SUBAGENT_EXTRA_ARG_NAMES,
  updateSubagentInputSchema,
} from "../../../src/plugin/tool/subagent-input-schema"

type JsonObject = Record<string, unknown>

function propsOf(schema: JsonObject): Record<string, JsonObject> {
  return schema.properties as Record<string, JsonObject>
}

function fakeEditor(initial: Map<string, JsonObject>) {
  const updates: string[] = []
  const editor = {
    list: () => [...initial.values()].map((tool) => ({ ...tool, id: String(tool.name) })),
    get: (id: string) => {
      const tool = initial.get(id)
      return tool ? { ...tool, id } : undefined
    },
    namespace: () => {},
    add: () => {},
    update: (id: string, update: (tool: V2ToolInfo) => void) => {
      const tool = initial.get(id)
      if (!tool) return
      updates.push(id)
      update(tool as unknown as V2ToolInfo)
    },
    remove: () => {},
  }
  return { editor: editor as unknown as V2ToolEditor, updates }
}

describe("subagent input schema extension", () => {
  test("returns a closed JSON-schema object covering native and matrixx args", () => {
    //#given the native subagent schema is an Effect schema object matrixx cannot introspect
    const nativeLike = { ast: "EffectSchema", fields: { agent: true } }
    //#when extended
    const schema = extendSubagentInputSchema(nativeLike)
    //#then the schema is plain JSON with all native and matrixx properties
    expect(schema.type).toBe("object")
    expect(schema.additionalProperties).toBe(false)
    expect(schema.required).toEqual(["agent", "description", "prompt"])
    expect(Object.keys(propsOf(schema))).toEqual([
      "agent",
      "description",
      "prompt",
      "model",
      "sessionID",
      "load_skills",
      "complexity",
      "background",
      "run_in_background",
    ])
    expect(JSON.parse(JSON.stringify(schema))).toEqual(schema)
  })

  test("declares load_skills as a string array", () => {
    //#given the extended schema
    const props = propsOf(extendSubagentInputSchema(undefined))
    //#then load_skills is an array of strings
    const loadSkills = props.load_skills as JsonObject
    expect(loadSkills.type).toBe("array")
    expect((loadSkills.items as JsonObject).type).toBe("string")
    expect(String(loadSkills.description)).toContain("tdd-enforcer")
  })

  test("declares complexity as an integer 1-5 or the literal auto", () => {
    //#given the extended schema
    const complexity = propsOf(extendSubagentInputSchema(undefined)).complexity as {
      anyOf?: JsonObject[]
    }
    //#then complexity accepts both forms
    const anyOf = complexity.anyOf ?? []
    const integerBranch = anyOf.find((branch) => branch.type === "integer")
    const autoBranch = anyOf.find((branch) => branch.type === "string")
    expect(integerBranch).toMatchObject({ minimum: 1, maximum: 5 })
    expect(autoBranch).toMatchObject({ enum: ["auto"] })
  })

  test("declares background flags as booleans", () => {
    //#given the extended schema
    const props = propsOf(extendSubagentInputSchema(undefined))
    //#then both background spellings are accepted booleans
    expect(props.background).toMatchObject({ type: "boolean" })
    expect(props.run_in_background).toMatchObject({ type: "boolean" })
  })

  test("merges a plain JSON-schema base without losing its properties or required list", () => {
    //#given an existing JSON schema with a custom property and open additionalProperties
    const base = {
      type: "object",
      properties: {
        agent: { type: "string", description: "custom agent" },
        custom: { type: "number" },
      },
      required: ["agent", "custom"],
      additionalProperties: true,
    }
    //#when extended
    const schema = extendSubagentInputSchema(base)
    const props = propsOf(schema)
    //#then base fields survive and matrixx extras are appended
    expect(props.custom).toEqual({ type: "number" })
    expect((props.agent as JsonObject).description).toBe("custom agent")
    for (const extra of SUBAGENT_EXTRA_ARG_NAMES) expect(props[extra]).toBeDefined()
    expect(schema.required).toEqual(["agent", "custom", "description", "prompt"])
    expect(schema.additionalProperties).toBe(true)
  })

  test("updateSubagentInputSchema rewrites the registered subagent tool input", () => {
    //#given an editor holding the native subagent tool
    const tools = new Map<string, JsonObject>([
      [
        "subagent",
        {
          name: "subagent",
          description: "native",
          input: { ast: "EffectSchema" },
          execute: async () => "",
        },
      ],
    ])
    const { editor, updates } = fakeEditor(tools)
    //#when the policy schema is applied
    updateSubagentInputSchema(editor)
    //#then the subagent input becomes the extended schema
    expect(updates).toEqual(["subagent"])
    const props = propsOf(tools.get("subagent")?.input as JsonObject)
    for (const extra of SUBAGENT_EXTRA_ARG_NAMES) expect(props[extra]).toBeDefined()
  })

  test("updateSubagentInputSchema is a no-op when subagent is not registered", () => {
    //#given an editor without a subagent tool
    const tools = new Map<string, JsonObject>()
    const { editor, updates } = fakeEditor(tools)
    //#when applied
    expect(() => updateSubagentInputSchema(editor)).not.toThrow()
    //#then nothing was updated
    expect(updates).toEqual([])
  })
})
