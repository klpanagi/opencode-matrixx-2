import { describe, expect, test } from "bun:test"
import {
  advanceMissionStage,
  clearMissionStop,
  createMissionState,
  incrementLoop,
  requestMissionStop,
  shouldContinueMission,
  touchMission,
} from "../../../src/features/mission-state/state-machine"
import { PROCESS_STAGES } from "../../../src/features/process-contract"

const NOW = "2026-01-02T10:00:00.000Z"
const EARLIER = "2026-01-01T00:00:00.000Z"

function baseState() {
  return createMissionState("/plans/feature.md", "ses-1", { now: NOW })
}

describe("mission state machine", () => {
  describe("createMissionState", () => {
    test("fills all defaults with an injected clock", () => {
      //#given a plan path, session id, and fixed clock
      //#when createMissionState is called
      const state = createMissionState("/plans/auth-refactor.md", "ses-abc", { now: NOW })

      //#then all process fields and defaults are present
      expect(state).toEqual({
        active_plan: "/plans/auth-refactor.md",
        started_at: NOW,
        updated_at: NOW,
        session_ids: ["ses-abc"],
        plan_name: "auth-refactor",
        mission_id: "mission-auth-refactor",
        mode: "full",
        stage: "intake",
        loop_counter: 0,
        stop_requested: false,
      })
      expect(state.agent).toBeUndefined()
      expect(state.verification).toBeUndefined()
      expect("verification" in state).toBe(false)
    })

    test("accepts a Date clock injection", () => {
      //#given a Date instead of an ISO string
      //#when createMissionState is called
      const state = createMissionState("/plans/plan.md", "ses-1", { now: new Date(NOW) })

      //#then started_at and updated_at use the injected Date
      expect(state.started_at).toBe(NOW)
      expect(state.updated_at).toBe(NOW)
    })

    test("derives deterministic mission_id from plan_name", () => {
      //#given two different paths with the same plan name
      //#when createMissionState is called for each
      const first = createMissionState("/a/plan-one.md", "ses-1", { now: NOW })
      const second = createMissionState("/b/plan-one.md", "ses-2", { now: NOW })

      //#then mission_id is stable and derived from plan_name
      expect(first.mission_id).toBe("mission-plan-one")
      expect(second.mission_id).toBe(first.mission_id)
    })

    test("supports legacy agent string shorthand and options overrides", () => {
      //#given the legacy string shorthand and an options object
      //#when createMissionState is called
      const shorthand = createMissionState("/x/feature.md", "ses-1", "niobe")
      const options = createMissionState("/x/feature.md", "ses-1", {
        agent: "niobe",
        mode: "bug-fix",
        stage: "execute",
        now: NOW,
      })

      //#then both carry the requested values
      expect(shorthand.agent).toBe("niobe")
      expect(options.agent).toBe("niobe")
      expect(options.mode).toBe("bug-fix")
      expect(options.stage).toBe("execute")
    })

    test("uses current time when no clock is injected", () => {
      //#given no injected clock
      const before = Date.now()

      //#when createMissionState is called
      const state = createMissionState("/x/feature.md", "ses-1")
      const after = Date.now()

      //#then started_at is now and updated_at matches it
      const started = Date.parse(state.started_at)
      expect(started).toBeGreaterThanOrEqual(before)
      expect(started).toBeLessThanOrEqual(after)
      expect(state.updated_at).toBe(state.started_at)
    })
  })

  describe("advanceMissionStage", () => {
    test("advances to the next stage in PROCESS_STAGES order", () => {
      //#given each stage except the last
      //#when advanceMissionStage is called without a target
      for (let i = 0; i < PROCESS_STAGES.length - 1; i++) {
        const next = advanceMissionStage({ ...baseState(), stage: PROCESS_STAGES[i] })

        //#then the next stage in the ladder is selected
        expect(next.stage).toBe(PROCESS_STAGES[i + 1])
      }
    })

    test("stays at the final stage", () => {
      //#given the last stage
      const last = PROCESS_STAGES[PROCESS_STAGES.length - 1]
      //#when advanceMissionStage is called without a target
      const next = advanceMissionStage({ ...baseState(), stage: last })
      //#then the stage does not move past the ladder
      expect(next.stage).toBe(last)
    })

    test("advances to an explicit target stage without mutating input", () => {
      //#given an intake-stage mission
      const state = baseState()
      //#when an explicit stage target is supplied
      const next = advanceMissionStage(state, "review")
      //#then the target is applied and the original is untouched
      expect(next.stage).toBe("review")
      expect(state.stage).toBe("intake")
      expect(next).not.toBe(state)
    })
  })

  describe("requestMissionStop / clearMissionStop", () => {
    test("requestMissionStop sets stop_requested without mutating input", () => {
      //#given a running mission
      const state = baseState()
      //#when a stop is requested
      const stopped = requestMissionStop(state)
      //#then only the returned copy is stopped
      expect(stopped.stop_requested).toBe(true)
      expect(state.stop_requested).toBe(false)
      expect(stopped).not.toBe(state)
    })

    test("clearMissionStop clears stop_requested without mutating input", () => {
      //#given a stopped mission
      const stopped = requestMissionStop(baseState())
      //#when the stop is cleared
      const cleared = clearMissionStop(stopped)
      //#then only the returned copy is cleared
      expect(cleared.stop_requested).toBe(false)
      expect(stopped.stop_requested).toBe(true)
      expect(cleared).not.toBe(stopped)
    })
  })

  describe("shouldContinueMission", () => {
    test("returns false when planComplete is true", () => {
      //#given a running mission and a complete plan
      //#when continuation is evaluated
      //#then the mission stops
      expect(shouldContinueMission(baseState(), true)).toBe(false)
    })

    test("returns false when stop_requested is true", () => {
      //#given a stopped mission and an incomplete plan
      //#when continuation is evaluated
      //#then the mission stops
      expect(shouldContinueMission(requestMissionStop(baseState()), false)).toBe(false)
    })

    test("returns false when both stop requested and plan complete", () => {
      //#given a stopped mission and a complete plan
      //#when continuation is evaluated
      //#then the mission stops
      expect(shouldContinueMission(requestMissionStop(baseState()), true)).toBe(false)
    })

    test("returns true when plan is incomplete and no stop requested", () => {
      //#given a running mission and an incomplete plan
      //#when continuation is evaluated
      //#then the mission continues
      expect(shouldContinueMission(baseState(), false)).toBe(true)
    })
  })

  describe("incrementLoop", () => {
    test("increments loop_counter without mutating input", () => {
      //#given a mission with a zero loop counter
      const state = baseState()
      //#when the loop counter is incremented
      const once = incrementLoop(state)
      const twice = incrementLoop(once)
      //#then the counter increases on copies only
      expect(once.loop_counter).toBe(1)
      expect(twice.loop_counter).toBe(2)
      expect(state.loop_counter).toBe(0)
      expect(once).not.toBe(state)
    })
  })

  describe("touchMission", () => {
    test("updates updated_at from the injected clock without mutating input", () => {
      //#given a mission created with an older timestamp
      const state = createMissionState("/plans/feature.md", "ses-1", { now: EARLIER })
      //#when it is touched with a newer clock
      const touched = touchMission(state, NOW)
      //#then only the copy receives the new updated_at
      expect(touched.updated_at).toBe(NOW)
      expect(state.updated_at).toBe(EARLIER)
      expect(touched).not.toBe(state)
    })

    test("uses a fresh timestamp when no clock is injected", () => {
      //#given a mission created with an old timestamp
      const state = createMissionState("/plans/feature.md", "ses-1", { now: EARLIER })
      //#when it is touched without a clock
      const touched = touchMission(state)
      //#then updated_at moves to a valid fresh timestamp
      expect(touched.updated_at).not.toBe(state.updated_at)
      expect(Number.isNaN(Date.parse(touched.updated_at))).toBe(false)
    })
  })
})
