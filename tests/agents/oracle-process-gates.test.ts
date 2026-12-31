/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import {
  createOracleSystemPrompt,
  ORACLE_SYSTEM_PROMPT,
} from "../../src/agents/definitions/oracle"

const RESOLVED_HEADER = "## RESOLVED PROCESS STRICT GATES"

describe("Oracle resolved process strict gates", () => {
  test("default prompt stays byte-identical and carries no resolved block", () => {
    //#given no process config
    //#when the prompt is assembled
    const prompt = createOracleSystemPrompt()

    //#then it matches the default export and has no resolved block
    expect(prompt).toBe(ORACLE_SYSTEM_PROMPT)
    expect(prompt).not.toContain(RESOLVED_HEADER)
  })

  test("seraph opt-out is resolved into a concrete value block", () => {
    //#given a process config disabling the seraph strict gate
    const process = { strict_gates: { seraph: false } }

    //#when the prompt is assembled
    const prompt = createOracleSystemPrompt({ process })

    //#then the appended block records both concrete gate values and a direct instruction
    expect(prompt).toContain(RESOLVED_HEADER)
    expect(prompt).toContain("process.strict_gates.seraph = false")
    expect(prompt).toContain("process.strict_gates.smith = true")
    expect(prompt).toContain("When process.strict_gates.seraph is false, skip the Seraph pre-planning consult.")
    expect(prompt).toContain("When process.strict_gates.smith is false, skip the Smith plan review.")
    expect(prompt).toContain("Gates marked true remain mandatory.")
    expect(prompt.slice(ORACLE_SYSTEM_PROMPT.length)).not.toContain("above")
    expect(prompt.startsWith(ORACLE_SYSTEM_PROMPT)).toBe(true)
  })

  test("smith opt-out is resolved into a concrete value block", () => {
    //#given a process config disabling the smith strict gate
    const process = { strict_gates: { smith: false } }

    //#when the prompt is assembled
    const prompt = createOracleSystemPrompt({ process })

    //#then the appended block records both concrete gate values and a direct instruction
    expect(prompt).toContain(RESOLVED_HEADER)
    expect(prompt).toContain("process.strict_gates.seraph = true")
    expect(prompt).toContain("process.strict_gates.smith = false")
    expect(prompt).toContain("When process.strict_gates.seraph is false, skip the Seraph pre-planning consult.")
    expect(prompt).toContain("When process.strict_gates.smith is false, skip the Smith plan review.")
    expect(prompt).toContain("Gates marked true remain mandatory.")
    expect(prompt.slice(ORACLE_SYSTEM_PROMPT.length)).not.toContain("above")
  })

  test("both opt-outs are resolved into a concrete value block", () => {
    //#given a process config disabling both strict gates
    const process = { strict_gates: { seraph: false, smith: false } }

    //#when the prompt is assembled
    const prompt = createOracleSystemPrompt({ process })

    //#then the appended block records both concrete values and a direct instruction
    expect(prompt).toContain(RESOLVED_HEADER)
    expect(prompt).toContain("process.strict_gates.seraph = false")
    expect(prompt).toContain("process.strict_gates.smith = false")
    expect(prompt).toContain("When process.strict_gates.seraph is false, skip the Seraph pre-planning consult.")
    expect(prompt).toContain("When process.strict_gates.smith is false, skip the Smith plan review.")
    expect(prompt).toContain("Gates marked true remain mandatory.")
    expect(prompt.slice(ORACLE_SYSTEM_PROMPT.length)).not.toContain("above")
  })
})
