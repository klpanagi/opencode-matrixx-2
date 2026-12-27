/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import {
  COMMAND_MODE_MAP,
  GATE_IDS,
  type GateId,
  type GateOverride,
  getProcessMode,
  MODE_REGISTRY,
  orderedSubset,
  PROCESS_MODE_IDS,
  PROCESS_STAGES,
  type ProcessModeId,
  type ProcessStage,
} from "../../../src/features/process-contract"

describe("process-contract constants", () => {
  test("exposes the 7 ordered process stages", () => {
    //#given the canonical stage ladder
    const expected: ProcessStage[] = ["intake", "plan", "execute", "verify", "review", "secure", "ship"]

    //#when reading PROCESS_STAGES
    const stages = PROCESS_STAGES

    //#then it matches the ladder in order
    expect(stages).toHaveLength(7)
    expect([...stages]).toEqual(expected)
  })

  test("exposes the 8 gate ids in order", () => {
    //#given the canonical gate list
    const expected: GateId[] = [
      "seraph",
      "smith",
      "plan-contract",
      "tdd",
      "definition-of-done",
      "review-panel",
      "security",
      "worktree-ship",
    ]

    //#when reading GATE_IDS
    const gates = GATE_IDS

    //#then it matches the expected gates
    expect(gates).toHaveLength(8)
    expect([...gates]).toEqual(expected)
  })

  test("exposes the 11 process mode ids", () => {
    //#given the mode registry table
    const expected: ProcessModeId[] = [
      "full",
      "small-change",
      "bug-fix",
      "bug-hunt",
      "refactor",
      "bdd",
      "security-audit",
      "quality-audit",
      "research",
      "redpill",
      "matrix-loop",
    ]

    //#when reading PROCESS_MODE_IDS
    const modeIds = PROCESS_MODE_IDS

    //#then it matches the table exactly
    expect(modeIds).toHaveLength(11)
    expect([...modeIds]).toEqual(expected)
  })

  test("does not expose the retired quality command as a process mode", () => {
    //#given the retired quality command id
    const retired = ["quality", "assurance"].join("-")

    //#when checking the mode id list and registry
    const modeIds: readonly string[] = PROCESS_MODE_IDS
    const registryKeys: readonly string[] = Object.keys(MODE_REGISTRY)

    //#then it is absent from both
    expect(modeIds).not.toContain(retired)
    expect(registryKeys).not.toContain(retired)
  })
})

describe("MODE_REGISTRY", () => {
  test("keys equal PROCESS_MODE_IDS", () => {
    //#given the declared mode id list and registry entries
    const keys = Object.keys(MODE_REGISTRY)

    //#when comparing the registry keys to the id list
    const keyCount = keys.length
    const idCount = PROCESS_MODE_IDS.length

    //#then the same 11 ids appear in the same order
    expect(keyCount).toBe(idCount)
    expect(keys).toEqual([...PROCESS_MODE_IDS])
  })

  test("every registry entry is self-consistent", () => {
    //#given every declared mode id
    for (const id of PROCESS_MODE_IDS) {
      //#when reading its registry entry
      const mode = MODE_REGISTRY[id]

      //#then the entry is well-formed and stage-ordered
      expect(mode.id).toBe(id)
      expect(mode.stages.length).toBeGreaterThan(0)
      expect([...mode.stages]).toEqual(orderedSubset(mode.stages))
      expect(mode.entryArtifact.length).toBeGreaterThan(0)
      expect(mode.exitArtifact.length).toBeGreaterThan(0)
      for (const override of mode.gateOverrides) {
        const gates: readonly string[] = GATE_IDS
        expect(gates).toContain(override.gate)
      }
    }
  })

  test("mode stages match the stage ladder table", () => {
    //#given the documented stage composition per mode
    const expected: Record<string, readonly ProcessStage[]> = {
      full: PROCESS_STAGES,
      "small-change": ["intake", "execute", "verify", "ship"],
      "bug-fix": ["intake", "plan", "execute", "verify", "review", "ship"],
      "bug-hunt": ["intake", "plan", "execute", "verify", "review", "ship"],
      refactor: ["intake", "plan", "execute", "verify", "review", "ship"],
      bdd: ["intake", "plan", "execute", "verify", "review", "ship"],
      "security-audit": ["intake", "plan", "execute", "verify", "secure", "ship"],
      "quality-audit": ["intake", "verify", "ship"],
      research: ["intake", "plan", "execute", "verify", "ship"],
      redpill: PROCESS_STAGES,
      "matrix-loop": PROCESS_STAGES,
    }

    //#when reading each mode's stages
    for (const [id, stages] of Object.entries(expected)) {
      const mode = getProcessMode(id as (typeof PROCESS_MODE_IDS)[number])

      //#then it matches the documented subset
      expect([...mode.stages]).toEqual([...stages])
    }
  })

  test("mode gate overrides match the stage ladder table", () => {
    //#given the documented overrides per mode
    const skipPlanReviewSecurity: GateOverride[] = [
      { gate: "seraph", action: "skip" },
      { gate: "smith", action: "skip" },
      { gate: "plan-contract", action: "skip" },
      { gate: "review-panel", action: "skip" },
      { gate: "security", action: "skip" },
    ]

    //#when reading each mode's gate overrides
    //#then the table's overrides are represented
    expect([...MODE_REGISTRY.full.gateOverrides]).toEqual([])
    expect([...MODE_REGISTRY["small-change"].gateOverrides]).toEqual(skipPlanReviewSecurity)
    for (const id of ["bug-fix", "bug-hunt", "refactor", "bdd"] as const) {
      expect([...MODE_REGISTRY[id].gateOverrides]).toEqual([
        { gate: "security", action: "skip-unless", unless: "security-related" },
      ])
    }
    expect([...MODE_REGISTRY["security-audit"].gateOverrides]).toEqual([
      { gate: "review-panel", action: "advisory" },
    ])
    expect([...MODE_REGISTRY["quality-audit"].gateOverrides]).toEqual(skipPlanReviewSecurity)
    expect([...MODE_REGISTRY.research.gateOverrides]).toEqual([
      { gate: "review-panel", action: "skip" },
      { gate: "security", action: "skip" },
    ])
    expect([...MODE_REGISTRY.redpill.gateOverrides]).toEqual([])
    expect([...MODE_REGISTRY["matrix-loop"].gateOverrides]).toEqual([])
  })

  test("mode entry and exit artifacts match the stage ladder table", () => {
    //#given the documented artifacts per mode
    const expected: Record<string, { entryArtifact: string; exitArtifact: string }> = {
      full: { entryArtifact: "request", exitArtifact: "PR to dev + verdict + evidence" },
      "small-change": { entryArtifact: "request", exitArtifact: "PR to dev" },
      "bug-fix": { entryArtifact: "bug report/reproducer", exitArtifact: "PR to dev" },
      "bug-hunt": { entryArtifact: "hunt scope", exitArtifact: "findings report" },
      refactor: { entryArtifact: "refactor target", exitArtifact: "PR to dev" },
      bdd: { entryArtifact: "BDD contract", exitArtifact: "PR to dev" },
      "security-audit": {
        entryArtifact: "audit scope",
        exitArtifact: "sentinel report .matrixx/audits/<run-N>/",
      },
      "quality-audit": {
        entryArtifact: "audit scope",
        exitArtifact: "advisory quality report",
      },
      research: { entryArtifact: "research question", exitArtifact: "research report" },
      redpill: { entryArtifact: "request", exitArtifact: "PR + overlay state" },
      "matrix-loop": { entryArtifact: "plan", exitArtifact: "loop verdict + PR" },
    }

    //#when reading each mode
    for (const [id, artifacts] of Object.entries(expected)) {
      const mode = getProcessMode(id as (typeof PROCESS_MODE_IDS)[number])

      //#then its entry and exit artifacts match
      expect(mode.entryArtifact).toBe(artifacts.entryArtifact)
      expect(mode.exitArtifact).toBe(artifacts.exitArtifact)
    }
  })
})

describe("getProcessMode", () => {
  test("returns the registry entry for a typed mode id", () => {
    //#given a known mode id
    const id = "research" as const

    //#when looking it up
    const mode = getProcessMode(id)

    //#then the exact registry entry is returned
    expect(mode).toBe(MODE_REGISTRY.research)
    expect(mode.id).toBe("research")
  })
})

describe("orderedSubset", () => {
  test("returns stages in PROCESS_STAGES order and removes duplicates", () => {
    //#given an unordered subset with duplicates
    const input = ["ship", "intake", "verify", "intake"] as const

    //#when canonicalizing the subset
    const result = orderedSubset(input)

    //#then it is filtered, ordered, and deduplicated
    expect(result).toEqual(["intake", "verify", "ship"])
    expect(input).toEqual(["ship", "intake", "verify", "intake"])
  })

  test("returns an empty list for an empty subset", () => {
    //#given no requested stages
    const input: readonly ProcessStage[] = []

    //#when canonicalizing the subset
    const result = orderedSubset(input)

    //#then the result is empty
    expect(result).toEqual([])
  })

  test("reorders a reversed full ladder back to canonical order", () => {
    //#given a reversed copy of the full ladder
    const reversed = [...PROCESS_STAGES].reverse()

    //#when canonicalizing it
    const result = orderedSubset(reversed)

    //#then it matches PROCESS_STAGES
    expect(result).toEqual([...PROCESS_STAGES])
  })
})

describe("COMMAND_MODE_MAP", () => {
  test("maps mode-initiating builtin commands to process modes", () => {
    //#given the expected command-to-mode mapping from the registry table
    const expected = {
      "start-work": "full",
      "matrix-loop": "matrix-loop",
      "rp-loop": "matrix-loop",
      refactor: "refactor",
      "bug-hunt": "bug-hunt",
      "bug-fix": "bug-fix",
      "bdd-pipeline": "bdd",
      "security-audit": "security-audit",
      "quality-audit": "quality-audit",
      research: "research",
      redpill: "redpill",
    } as const

    //#when reading COMMAND_MODE_MAP
    const actual = COMMAND_MODE_MAP

    //#then it matches the documented mapping
    expect(actual).toEqual(expected)
  })

  test("omits loop controls and the retired quality command from the map", () => {
    //#given non-mode-initiating commands
    const retired = ["quality", "assurance"].join("-")
    const omitted = [
      "stop-continuation",
      "cancel-loop",
      "end-redpill",
      "completion-review",
      retired,
    ]

    //#when checking the command map
    for (const command of omitted) {
      //#then each is absent
      expect(Object.keys(COMMAND_MODE_MAP)).not.toContain(command)
    }
  })

  test("every mapped command targets a declared process mode", () => {
    //#given all values in COMMAND_MODE_MAP
    const modeIds: readonly string[] = PROCESS_MODE_IDS

    //#when reading each target
    for (const modeId of Object.values(COMMAND_MODE_MAP)) {
      //#then the target exists in the mode id list and registry
      expect(modeIds).toContain(modeId)
      expect(Object.keys(MODE_REGISTRY)).toContain(modeId)
    }
  })
})
