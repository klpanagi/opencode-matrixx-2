import { readFileSync } from "node:fs"
import { CANONICAL_SECTIONS, REQUIRED_TASK_SUBFIELDS } from "../../../src/features/plan-contract/constants"

export const CONFORMANT_PLAN = readFileSync(
  new URL("./conformant-plan.md", import.meta.url),
  "utf8",
)

export interface ConformantPlanOptions {
  title?: string
  frontMatter?: string
  sectionBodies?: Partial<Record<string, string>>
  tasks?: string[]
}

export function buildTaskBlock(taskNumber: number, title: string, checked = false): string {
  const lines: string[] = [`- [${checked ? "x" : " "}] ${taskNumber}. ${title}`, ""]
  for (const label of REQUIRED_TASK_SUBFIELDS) {
    lines.push(`  **${label}**:`, `  - detail ${taskNumber}`, "")
  }
  return lines.join("\n")
}

/**
 * Build a strict-conformant plan: all 10 canonical H2 sections in order, each
 * task declaring the required subfields. Callers override specific section
 * bodies to exercise targeted content while keeping the contract satisfied.
 */
export function buildConformantPlan(options: ConformantPlanOptions = {}): string {
  const lines: string[] = [options.title ?? "# Conformant Plan", ""]
  for (const section of CANONICAL_SECTIONS) {
    lines.push(`## ${section}`, "")
    const override = options.sectionBodies?.[section]
    if (override !== undefined) {
      lines.push(override.replace(/\n+$/, ""), "")
      continue
    }
    if (section === "TODOs") {
      const taskTitles = options.tasks ?? ["Implement the feature"]
      const blocks = taskTitles.map((title, index) => buildTaskBlock(index + 1, title))
      lines.push(blocks.join("\n"))
      continue
    }
    lines.push("Body content.", "")
  }
  return `${options.frontMatter ?? ""}${lines.join("\n")}\n`
}
