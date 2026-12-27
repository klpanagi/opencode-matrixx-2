/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { isPlanComplete } from "../../../src/features/mission-state/completion"

describe("isPlanComplete — canonical completion predicate", () => {
  test("forceCompletion true overrides any total/status", () => {
    //#given zero tasks and a non-completed status plus the explicit override
    const res = isPlanComplete({ total: 0, completed: 0, status: "pending", forceCompletion: true })

    //#when evaluated
    //#then the override passes regardless of total/status
    expect(res).toBe(true)
    expect(isPlanComplete({ total: 3, completed: 1, status: "in_progress", forceCompletion: true })).toBe(true)
  })

  test("zero-task plan is never complete (RUL-3)", () => {
    //#given a plan with total 0 and status completed
    //#when evaluated
    //#then it is not complete
    expect(isPlanComplete({ total: 0, completed: 0, status: "completed" })).toBe(false)
  })

  test("all tasks checked with status completed is complete", () => {
    //#given 2 of 2 tasks checked and status completed
    //#when evaluated
    //#then it is complete
    expect(isPlanComplete({ total: 2, completed: 2, status: "completed" })).toBe(true)
  })

  test("all tasks checked with status in_progress is not complete", () => {
    //#given 2 of 2 tasks checked but status still in_progress
    //#when evaluated
    //#then the status gate rejects completion
    expect(isPlanComplete({ total: 2, completed: 2, status: "in_progress" })).toBe(false)
  })

  test("partial checkboxes with status completed is not complete", () => {
    //#given 1 of 2 tasks checked and status completed
    //#when evaluated
    //#then the checkbox gate rejects completion
    expect(isPlanComplete({ total: 2, completed: 1, status: "completed" })).toBe(false)
  })
})
