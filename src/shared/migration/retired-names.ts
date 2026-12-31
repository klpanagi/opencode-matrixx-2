// Migration maps: retired names → current names (for disabled_* auto-upgrade).
// `null` = recognized, no surviving target: strip from the effective list with one warn.
export const RETIRED_SKILL_NAMES: Record<string, string | null> = {
  "security-review": null,
}

export const RETIRED_COMMAND_NAMES: Record<string, string | null> = {
  "quality-assurance": null,
}

export function migrateRetiredNames(
  names: string[],
  retired: Record<string, string | null>,
): { migrated: string[]; changed: boolean; removed: string[] } {
  const migrated: string[] = []
  const removed: string[] = []
  let changed = false

  for (const name of names) {
    if (!Object.hasOwn(retired, name)) {
      migrated.push(name)
      continue
    }
    const mapping = retired[name]
    if (mapping === null) {
      removed.push(name)
      changed = true
      continue
    }
    if (typeof mapping === "string") {
      if (mapping !== name) {
        changed = true
      }
      migrated.push(mapping)
      continue
    }
    migrated.push(name)
  }

  return { migrated, changed, removed }
}

export function migrateSkillNames(
  names: string[],
): { migrated: string[]; changed: boolean; removed: string[] } {
  return migrateRetiredNames(names, RETIRED_SKILL_NAMES)
}

export function migrateCommandNames(
  names: string[],
): { migrated: string[]; changed: boolean; removed: string[] } {
  return migrateRetiredNames(names, RETIRED_COMMAND_NAMES)
}
