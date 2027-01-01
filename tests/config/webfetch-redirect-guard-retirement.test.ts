/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { MatrixxConfigSchema } from "../../src/config/schema/matrixx-config"
import { HOOK_NAME_MAP, migrateHookNames } from "../../src/shared/migration/hook-names"
const RETIRED_HOOK_NAME = "webfetch-redirect-guard"
describe("webfetch-redirect-guard retirement", () => {
  test("disabled_hooks carrying the retired name pass full config parsing", () => {
    //#given a config written before the hook was retired
    const raw = { disabled_hooks: [RETIRED_HOOK_NAME] }
    //#when the full root schema parses it
    const result = MatrixxConfigSchema.safeParse(raw)
    //#then it loads without an invalid_enum error
    expect(result.success).toBe(true)
  })
  test("HOOK_NAME_MAP maps it to null", () => {
    //#given the migration map
    const map: Record<string, string | null> = HOOK_NAME_MAP
    //#then it is recognized with no surviving target
    expect(Object.hasOwn(map, RETIRED_HOOK_NAME)).toBe(true)
    expect(map[RETIRED_HOOK_NAME]).toBeNull()
  })
  test("migrateHookNames strips it and reports it removed", () => {
    //#given a disabled_hooks list written before the retirement
    const hooks = [RETIRED_HOOK_NAME]
    //#when the migration runs
    const result = migrateHookNames(hooks)
    //#then it is stripped with no replacement
    expect(result.migrated).toEqual([])
    expect(result.changed).toBe(true)
    expect(result.removed).toEqual([RETIRED_HOOK_NAME])
  })
  test("a surviving hook name is untouched alongside it", () => {
    //#given the retired name next to a surviving hook
    const hooks = [RETIRED_HOOK_NAME, "session-notification"]
    //#when the migration runs
    const result = migrateHookNames(hooks)
    //#then the retired name is removed and the survivor remains
    expect(result.migrated).toEqual(["session-notification"])
    expect(result.changed).toBe(true)
    expect(result.removed).toEqual([RETIRED_HOOK_NAME])
  })
})
