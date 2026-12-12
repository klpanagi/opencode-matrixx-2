/**
 * Import-order smoke test: `./constants` is loaded BEFORE `hook.ts` requests it.
 * The mirror of `import-order-hook-first.test.ts`; together they prove the
 * extracted cluster has no import cycle in either evaluation order.
 */
import { describe, expect, test } from "bun:test"
import {
  commandHead,
  isPassthroughOnly,
  isSimpleCommand,
  RTK_PASSTHROUGH_COMMANDS,
} from "../../../src/hooks/rtk-bash-rewriter/constants"
import type { MatrixxConfig } from "../../../src/config"
import { createRtkBashRewriterHook } from "../../../src/hooks/rtk-bash-rewriter/hook"

describe("rtk-bash-rewriter import order (constants first)", () => {
  test("constants.ts and hook.ts both resolve every symbol", () => {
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
