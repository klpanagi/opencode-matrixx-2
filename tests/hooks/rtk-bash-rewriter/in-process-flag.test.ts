import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { MatrixxConfig } from "../../../src/config"
import { IN_PROCESS_PINNED_VERSION } from "../../../src/hooks/rtk-bash-rewriter/constants"
import {
  createRtkBashRewriterHook,
  type RtkBashRewriterDeps,
  type RtkRewriteProcess,
} from "../../../src/hooks/rtk-bash-rewriter/hook"
import type { MatrixxContext } from "../../../src/plugin/tool/context"

const CTX = {} as MatrixxContext
const ENV_KEY = "MATRIXX_RTK_IN_PROCESS"

let originalEnv: string | undefined

beforeEach(() => {
  originalEnv = process.env[ENV_KEY]
  delete process.env[ENV_KEY]
})

afterEach(() => {
  if (originalEnv === undefined) {
    delete process.env[ENV_KEY]
  } else {
    process.env[ENV_KEY] = originalEnv
  }
})

function streamFromString(value: string): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(value))
      controller.close()
    },
  })
}

interface SpawnSpy {
  readonly deps: RtkBashRewriterDeps
  readonly calls: string[]
}

/** Fake spawn that records every subprocess and behaves like a successful rewrite. */
function createSpawnSpy(): SpawnSpy {
  const calls: string[] = []
  const spawn = (cmd: string[]): RtkRewriteProcess => {
    const command = cmd[2] ?? ""
    calls.push(command)
    return { exited: Promise.resolve(3), stdout: streamFromString(`rtk ${command}`) }
  }
  return {
    calls,
    deps: {
      which: () => "/usr/bin/rtk",
      probe: () => ({ capability: "rewrite", version: IN_PROCESS_PINNED_VERSION }),
      spawn,
    },
  }
}

async function runGitStatus(hook: ReturnType<typeof createRtkBashRewriterHook>) {
  const output: { args: Record<string, unknown> } = { args: { command: "git status" } }
  await hook["tool.execute.before"]({ tool: "bash", sessionID: "test", callID: "1" }, output)
  return output
}

describe("in-process rewrite fail-open flag", () => {
  test("config flag false restores the spawn path", async () => {
    //#given: the config flag explicitly disables in-process rewriting
    const spy = createSpawnSpy()
    const config = { rtk: { enabled: true, in_process_rewrite: false } } as MatrixxConfig
    const hook = createRtkBashRewriterHook(CTX, config, spy.deps)

    //#when: an eligible command runs through the hook
    const output = await runGitStatus(hook)

    //#then: exactly one spawn happened, and it produced the rewrite
    expect(spy.calls).toEqual(["git status"])
    expect(output.args.command).toBe("rtk git status")
  })

  test("MATRIXX_RTK_IN_PROCESS=0 restores the spawn path", async () => {
    //#given: the config leaves the flag unset but the env kill switch is on
    process.env[ENV_KEY] = "0"
    const spy = createSpawnSpy()
    const config = { rtk: { enabled: true } } as MatrixxConfig
    const hook = createRtkBashRewriterHook(CTX, config, spy.deps)

    //#when: an eligible command runs through the hook
    const output = await runGitStatus(hook)

    //#then: exactly one spawn happened, and it produced the rewrite
    expect(spy.calls).toEqual(["git status"])
    expect(output.args.command).toBe("rtk git status")
  })

  test("defaults to in-process rewriting when neither switch disables it", async () => {
    //#given: config flag unset and env unset
    const spy = createSpawnSpy()
    const config = { rtk: { enabled: true } } as MatrixxConfig
    const hook = createRtkBashRewriterHook(CTX, config, spy.deps)

    //#when: an eligible command runs through the hook
    const output = await runGitStatus(hook)

    //#then: no spawn, and the table rewrite still applied
    expect(spy.calls).toEqual([])
    expect(output.args.command).toBe("rtk git status")
  })
})
