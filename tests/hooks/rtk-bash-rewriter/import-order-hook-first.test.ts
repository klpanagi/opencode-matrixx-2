/**
 * Import-order smoke test: `hook.ts` (which imports `./constants`) is loaded
 * BEFORE `./constants` is requested directly. Guards against a TDZ cycle that
 * `tsc` cannot see when the constants cluster moves out of `hook.ts`.
 */
import { describe, expect, test } from "bun:test"
import type { MatrixxConfig } from "../../../src/config"
import { createRtkBashRewriterHook } from "../../../src/hooks/rtk-bash-rewriter/hook"
import {
  commandHead,
  isPassthroughOnly,
  isSimpleCommand,
  RTK_PASSTHROUGH_COMMANDS,
} from "../../../src/hooks/rtk-bash-rewriter/constants"

describe("rtk-bash-rewriter import order (hook first)", () => {
  test("hook.ts and constants.ts both resolve every symbol", () => {
    //#given
    const config = { rtk: { enabled: true } } as MatrixxConfig
    //#when
    const hook = createRtkBashRewriterHook({} as never, config, { which: () => null })
    //#then
    expect(typeof createRtkBashRewriterHook).toBe("function")
    expect(typeof isPassthroughOnly).toBe("function")
    expect(typeof isSimpleCommand).toBe("function")
    expect(typeof commandHead).toBe("function")
    expect(RTK_PASSTHROUGH_COMMANDS.has("which")).toBe(true)
    expect(isPassthroughOnly("echo hello")).toBe(true)
    expect(isSimpleCommand("git status")).toBe(true)
    expect(commandHead("git status")).toBe("git")
    expect(hook["tool.execute.before"]).toBeDefined()
  })
})
