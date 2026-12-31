import type { ProcessConfigInput } from "../../config/schema/process"

let activeProcessConfig: ProcessConfigInput | null | undefined

export function setActiveProcessConfig(processConfig: ProcessConfigInput | null | undefined): void {
  activeProcessConfig = processConfig
}

export function getActiveProcessConfig(): ProcessConfigInput | null | undefined {
  return activeProcessConfig
}

export function resolveActiveProcessConfig(
  processConfig?: ProcessConfigInput | null,
): ProcessConfigInput | null | undefined {
  return processConfig === undefined ? getActiveProcessConfig() : processConfig
}

export function resetActiveProcessConfig(): void {
  activeProcessConfig = undefined
}
