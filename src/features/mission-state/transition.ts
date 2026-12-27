import { clearMissionStop, touchMission } from "./state-machine"
import { readMissionState, writeMissionState } from "./storage"
import type { MissionState } from "./types"

export function updateMissionState(
  directory: string,
  transform: (state: MissionState) => MissionState,
  now?: Date | string,
): MissionState | null {
  const current = readMissionState(directory)
  if (!current) {
    return null
  }
  const next = touchMission(transform(current), now)
  if (!writeMissionState(directory, next)) {
    return null
  }
  return next
}

export function clearMissionStopRequest(
  directory: string,
  now?: Date | string,
): MissionState | null {
  const current = readMissionState(directory)
  if (!current) {
    return null
  }
  if (!current.stop_requested) {
    return current
  }
  return updateMissionState(directory, clearMissionStop, now)
}
