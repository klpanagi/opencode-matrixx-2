import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { PlanSectionIndexEntry } from "../../tools/plan/types"
import { resolveDoDEvidence } from "./evidence-resolve"
import type { DoDEvidence } from "./evidence-types"
import type { GatheredReviewInputs } from "./gather-types"
import type { DeterministicInputs, TestDecisionFacts, TestObservationFacts } from "./rubric-types"

const TEST_FILE_PATTERN = /\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$/i
const BULLET_PATTERN = /^(?:[-*+]|\d+\.)\s+(.*)$/

function sectionBody(
  content: string,
  sections: readonly PlanSectionIndexEntry[],
  id: string,
): string | null {
  const entry = sections.find((section) => section.id === id)
  if (entry === undefined) return null
  return content.split("\n").slice(entry.startLine, entry.endLine - 1).join("\n")
}

function stripToken(token: string): string {
  return token.replace(/^[`"'([{]+/, "").replace(/[`"'\])},.;:]+$/, "")
}

function deliverableTokens(item: string): string[] {
  const backticked = [...item.matchAll(/`([^`]+)`/g)]
    .map((match) => stripToken(match[1] ?? ""))
    .filter((token) => token !== "")
  if (backticked.length > 0) return backticked
  return item
    .split(/\s+/)
    .map(stripToken)
    .filter((token) => token !== "" && !token.startsWith("[") && (token.includes("/") || token.includes(".")))
}

export function extractDeclaredDeliverables(
  content: string,
  sections: readonly PlanSectionIndexEntry[],
): string[] | null {
  const body = sectionBody(content, sections, "concrete-deliverables")
  if (body === null) return null
  const deliverables: string[] = []
  for (const raw of body.split("\n")) {
    const match = BULLET_PATTERN.exec(raw.trim())
    if (match === null) continue
    const item = (match[1] ?? "").trim()
    if (item === "" || item.startsWith("[")) continue
    deliverables.push(...deliverableTokens(item))
  }
  return deliverables
}

export function extractTestDecision(
  content: string,
  sections: readonly PlanSectionIndexEntry[],
  gathered: GatheredReviewInputs,
): TestDecisionFacts | null {
  const body = sectionBody(content, sections, "test-decision")
  if (body === null) return null
  const declaredTaskCount = gathered.tasks.length > 0 ? gathered.tasks.length : gathered.progress.total
  return { plannedTdd: /\bTDD\b/i.test(body), declaredTaskCount }
}

export function observeTestFiles(
  directory: string,
  gathered: GatheredReviewInputs,
): TestObservationFacts | null {
  if (gathered.drift.unscorable) return null
  const testPaths = gathered.drift.nameStatus
    .map((file) => file.path)
    .filter((path) => TEST_FILE_PATTERN.test(path))
  let tddMarkedTests = 0
  for (const path of testPaths) {
    let source = ""
    try {
      source = readFileSync(join(directory, path), "utf-8")
    } catch {
      source = ""
    }
    if (/\/\/\s*#given\b/.test(source)) tddMarkedTests += 1
  }
  return { testFiles: testPaths.length, tddMarkedTests }
}

export function buildDeterministicEvidence(dod: readonly string[]): DoDEvidence[] {
  return dod.map((_, index) =>
    resolveDoDEvidence({
      itemId: `dod-${index + 1}`,
      notepad: null,
      evidenceFiles: [],
    }),
  )
}

export function buildDeterministicInputs(params: {
  content: string
  sections: readonly PlanSectionIndexEntry[]
  gathered: GatheredReviewInputs
  directory: string
}): DeterministicInputs {
  const { content, sections, gathered, directory } = params
  return {
    dod: gathered.dod,
    progress: gathered.progress,
    attribution: gathered.attribution,
    drift: gathered.drift,
    degradation: gathered.degradation,
    evidence: buildDeterministicEvidence(gathered.dod),
    declaredDeliverables: extractDeclaredDeliverables(content, sections),
    testDecision: extractTestDecision(content, sections, gathered),
    tests: observeTestFiles(directory, gathered),
  }
}
