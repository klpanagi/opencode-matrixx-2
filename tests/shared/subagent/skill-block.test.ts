/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import {
  parseLeadingSkillBlocks,
  SKILL_CONTENT_CLOSE_TAG,
  SKILL_CONTENT_OPEN_TAG,
  wrapSkillContent,
} from "../../../src/shared/subagent/skill-block"
import { SOFTWARE_DEV_ENFORCEMENT_MARKER } from "../../../src/shared/software-dev-gating/constants"

describe("wrapSkillContent", () => {
  test("wraps content and prompt with skill-content tags", () => {
    //#given
    const content = "SKILL"
    const prompt = "do work"

    //#when
    const wrapped = wrapSkillContent(content, prompt)

    //#then
    expect(wrapped.startsWith(`${SKILL_CONTENT_OPEN_TAG}\n`)).toBe(true)
    expect(wrapped).toContain(content)
    expect(wrapped).toContain(`${SKILL_CONTENT_CLOSE_TAG}\n\n${prompt}`)
    expect(wrapped.endsWith(prompt)).toBe(true)
  })
})

describe("parseLeadingSkillBlocks", () => {
  test("roundtrips a wrapped skill block", () => {
    //#given
    const input = wrapSkillContent("SKILL", "do work")

    //#when
    const parsed = parseLeadingSkillBlocks(input)

    //#then
    expect(parsed.hadSkillBlocks).toBe(true)
    expect(parsed.skillText).toBe("SKILL")
    expect(parsed.userText).toBe("do work")
  })

  test("does not consume an unclosed open tag", () => {
    //#given
    const input = `${SKILL_CONTENT_OPEN_TAG}\nSKILL\ndo work`

    //#when
    const parsed = parseLeadingSkillBlocks(input)

    //#then
    expect(parsed.hadSkillBlocks).toBe(false)
    expect(parsed.skillText).toBe("")
    expect(parsed.userText).toBe(input)
  })

  test("does not consume an unclosed enforcement open tag", () => {
    //#given
    const input = `<system-reminder>${SOFTWARE_DEV_ENFORCEMENT_MARKER}\n<ENF/>\ndo work`

    //#when
    const parsed = parseLeadingSkillBlocks(input)

    //#then
    expect(parsed.hadSkillBlocks).toBe(false)
    expect(parsed.userText).toBe(input)
  })

  test("does not consume a non-leading marker", () => {
    //#given
    const input = `prose before tag ${wrapSkillContent("SKILL", "do work")}`

    //#when
    const parsed = parseLeadingSkillBlocks(input)

    //#then
    expect(parsed.hadSkillBlocks).toBe(false)
    expect(parsed.skillText).toBe("")
    expect(parsed.userText).toBe(input)
  })

  test("consumes consecutive leading enforcement and skill blocks", () => {
    //#given
    const enforcementBody = `${SOFTWARE_DEV_ENFORCEMENT_MARKER}\n<ENF/>`
    const enforcementBlock = `<system-reminder>${enforcementBody}</system-reminder>`
    const input = `${enforcementBlock}\n${wrapSkillContent("SKILL", "do work")}`

    //#when
    const parsed = parseLeadingSkillBlocks(input)

    //#then
    expect(parsed.hadSkillBlocks).toBe(true)
    expect(parsed.skillText).toBe(`${enforcementBody}\n\nSKILL`)
    expect(parsed.userText).toBe("do work")
  })

  test("returns byte-identical text when no markers are present", () => {
    //#given
    const input = "just a plain prompt\nwith lines"

    //#when
    const parsed = parseLeadingSkillBlocks(input)

    //#then
    expect(parsed.hadSkillBlocks).toBe(false)
    expect(parsed.skillText).toBe("")
    expect(parsed.userText).toBe(input)
  })

  test("strips only leading newline characters after a consumed block", () => {
    //#given
    const input = `${SKILL_CONTENT_OPEN_TAG}\nSKILL\n${SKILL_CONTENT_CLOSE_TAG}\n\n\n\n  user prompt`

    //#when
    const parsed = parseLeadingSkillBlocks(input)

    //#then
    expect(parsed.hadSkillBlocks).toBe(true)
    expect(parsed.skillText).toBe("SKILL")
    expect(parsed.userText).toBe("  user prompt")
  })

  test("returns empty userText when only blocks are present", () => {
    //#given
    const input = `${SKILL_CONTENT_OPEN_TAG}\nSKILL\n${SKILL_CONTENT_CLOSE_TAG}\n\n`

    //#when
    const parsed = parseLeadingSkillBlocks(input)

    //#then
    expect(parsed.hadSkillBlocks).toBe(true)
    expect(parsed.skillText).toBe("SKILL")
    expect(parsed.userText).toBe("")
  })
})
