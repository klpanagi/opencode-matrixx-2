import { existsSync } from "node:fs"
import { join } from "node:path"
import { readPlanFile } from "./plan-file-read"
import { countPlanProgressFromContent, readMissionState } from "./storage"

export function resolveActivePlanName(directory: string): string | null {
  const mission = readMissionState(directory)
  if (!mission) return null
  const planName = mission.plan_name
  if (!planName) return null
  const planPath = mission.active_plan || join(directory, ".matrixx", "plans", `${planName}.md`)
  if (!existsSync(planPath)) return null
  const content = readPlanFile(planPath)
  if (content === null) return null
  const progress = countPlanProgressFromContent(content)
  if (progress.total === 0 || progress.completed >= progress.total) return null
  return planName
}
