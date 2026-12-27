/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import {
  MatrixxConfigSchema,
  resolveSoftwareDevEnforcement,
  SoftwareDevEnforcementConfigSchema,
  SOFTWARE_DEV_ENFORCEMENT_DEFAULT_EXECUTORS_SUBSET,
  SOFTWARE_DEV_ENFORCEMENT_DEFAULT_ORCHESTRATORS,
} from "../../src/config/schema"
import {
  isSoftwareDevExecutorTarget,
  isSoftwareDevOrchestratorTarget,
} from "../../src/shared/software-dev-enforcement/targets"

describe("softwareDevEnforcement schema defaults", () => {
  test("defaults to full built-in behavior when input is empty", () => {
    //#given
    const raw = {}

    //#when
    const result = SoftwareDevEnforcementConfigSchema.parse(raw)

    //#then
    expect(result.enabled).toBe(true)
    expect(result.enforceOnContinuations).toBe(true)
    expect(result.mode).toBe("failClosed")
    expect(result.orchestrators).toEqual(["morpheus", "niobe"])
    expect(result.orchestrators).toEqual([...SOFTWARE_DEV_ENFORCEMENT_DEFAULT_ORCHESTRATORS])
    expect(result.executorsSubset).toEqual([...SOFTWARE_DEV_ENFORCEMENT_DEFAULT_EXECUTORS_SUBSET])
  })

  test("resolves defaults via MatrixxConfig when the block is empty", () => {
    //#given
    const raw = { softwareDevEnforcement: {} }

    //#when
    const result = MatrixxConfigSchema.parse(raw)

    //#then
    expect(result.softwareDevEnforcement?.enabled).toBe(true)
    expect(result.softwareDevEnforcement?.mode).toBe("failClosed")
  })

  test("absent softwareDevEnforcement key resolves to enabled via helper", () => {
    //#given
    const raw = {}

    //#when
    const parsed = MatrixxConfigSchema.parse(raw)
    const result = resolveSoftwareDevEnforcement(parsed.softwareDevEnforcement)

    //#then
    expect(result.enabled).toBe(true)
    expect(result.enforceOnContinuations).toBe(true)
  })

  test("rejects executorsSubset containing software-dev", () => {
    //#given
    const raw = { executorsSubset: ["tdd-enforcer", "software-dev"] }

    //#when
    const result = SoftwareDevEnforcementConfigSchema.safeParse(raw)

    //#then
    expect(result.success).toBe(false)
  })

  test("rejects executorsSubset containing software-dev case-insensitively", () => {
    //#given
    const raw = { executorsSubset: ["Software-Dev"] }

    //#when
    const result = SoftwareDevEnforcementConfigSchema.safeParse(raw)

    //#then
    expect(result.success).toBe(false)
  })

  test("accepts custom orchestrators redefining the full-template set", () => {
    //#given
    const raw = { orchestrators: ["oracle"] }

    //#when
    const result = SoftwareDevEnforcementConfigSchema.parse(raw)

    //#then
    expect(result.orchestrators).toEqual(["oracle"])
  })
})

describe("softwareDevEnforcement precedence", () => {
  test("resolveSoftwareDevEnforcement applies field values over built-in defaults", () => {
    //#given
    const input = { orchestrators: ["oracle"], mode: "autoAppend" as const }

    //#when
    const result = resolveSoftwareDevEnforcement(input)

    //#then
    expect(result.orchestrators).toEqual(["oracle"])
    expect(result.mode).toBe("autoAppend")
    expect(result.enabled).toBe(true)
  })
})

describe("software-dev resolved-target helpers", () => {
  test("default orchestrators are morpheus + niobe only (keymaker/oracle excluded)", () => {
    //#given the default orchestrator set
    //#when each candidate is classified
    const matched = ["morpheus", "NIOBE", "keymaker", "oracle"].map((name) =>
      isSoftwareDevOrchestratorTarget(name),
    )

    //#then only morpheus and niobe match, case-insensitively
    expect(matched).toEqual([true, true, false, false])
  })

  test("custom orchestrators list redefines the full-template set", () => {
    //#given
    const enforcement = { orchestrators: ["oracle"] }

    //#when
    const morpheus = isSoftwareDevOrchestratorTarget("morpheus", enforcement)
    const oracle = isSoftwareDevOrchestratorTarget("oracle", enforcement)

    //#then
    expect(morpheus).toBe(false)
    expect(oracle).toBe(true)
  })

  test("executor helper matches code-writing mouse-* workers and sati only", () => {
    //#when
    const mouseSource = isSoftwareDevExecutorTarget("mouse-source")
    const sati = isSoftwareDevExecutorTarget("sati")
    const plainMouse = isSoftwareDevExecutorTarget("mouse")
    const transmission = isSoftwareDevExecutorTarget("mouse-transmission")
    const oracle = isSoftwareDevExecutorTarget("oracle")

    //#then
    expect(mouseSource).toBe(true)
    expect(sati).toBe(true)
    expect(plainMouse).toBe(false)
    expect(transmission).toBe(false)
    expect(oracle).toBe(false)
  })
})
