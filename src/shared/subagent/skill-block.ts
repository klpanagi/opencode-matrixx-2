import { SOFTWARE_DEV_ENFORCEMENT_MARKER } from "../software-dev-gating/constants"

export const SKILL_CONTENT_OPEN_TAG = "<matrixx-skill-content>"
export const SKILL_CONTENT_CLOSE_TAG = "</matrixx-skill-content>"

const SYSTEM_REMINDER_OPEN_TAG = "<system-reminder>"
const SYSTEM_REMINDER_CLOSE_TAG = "</system-reminder>"
const ENFORCEMENT_OPEN_PREFIX = `${SYSTEM_REMINDER_OPEN_TAG}${SOFTWARE_DEV_ENFORCEMENT_MARKER}`

export interface ParsedSkillBlocks {
  skillText: string
  userText: string
  hadSkillBlocks: boolean
}

export function wrapSkillContent(content: string, prompt: string): string {
  return `${SKILL_CONTENT_OPEN_TAG}\n${content}\n${SKILL_CONTENT_CLOSE_TAG}\n\n${prompt}`
}

function normalizeBlockBody(body: string): string {
  return body.replace(/^\r?\n/, "").replace(/\r?\n$/, "")
}

export function parseLeadingSkillBlocks(text: string): ParsedSkillBlocks {
  const bodies: string[] = []
  let remaining = text

  while (true) {
    if (remaining.startsWith(SKILL_CONTENT_OPEN_TAG)) {
      const closeIndex = remaining.indexOf(SKILL_CONTENT_CLOSE_TAG, SKILL_CONTENT_OPEN_TAG.length)
      if (closeIndex === -1) break
      bodies.push(normalizeBlockBody(remaining.slice(SKILL_CONTENT_OPEN_TAG.length, closeIndex)))
      remaining = remaining.slice(closeIndex + SKILL_CONTENT_CLOSE_TAG.length)
    } else if (remaining.startsWith(ENFORCEMENT_OPEN_PREFIX)) {
      const closeIndex = remaining.indexOf(SYSTEM_REMINDER_CLOSE_TAG, SYSTEM_REMINDER_OPEN_TAG.length)
      if (closeIndex === -1) break
      bodies.push(normalizeBlockBody(remaining.slice(SYSTEM_REMINDER_OPEN_TAG.length, closeIndex)))
      remaining = remaining.slice(closeIndex + SYSTEM_REMINDER_CLOSE_TAG.length)
    } else {
      break
    }
    remaining = remaining.replace(/^(?:\r?\n)+/, "")
  }

  if (bodies.length === 0) {
    return { skillText: "", userText: text, hadSkillBlocks: false }
  }
  return { skillText: bodies.join("\n\n"), userText: remaining, hadSkillBlocks: true }
}
