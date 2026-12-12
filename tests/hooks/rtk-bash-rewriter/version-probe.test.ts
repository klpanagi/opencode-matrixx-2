import { describe, expect, test } from "bun:test"
import type { MatrixxConfig } from "../../../src/config"
import { IN_PROCESS_PINNED_VERSION } from "../../../src/hooks/rtk-bash-rewriter/constants"
import {
  createRtkBashRewriterHook,
  type RtkBashRewriterDeps,
  type RtkProbeResult,
  type RtkRewriteProcess,
} from "../../../src/hooks/rtk-bash-rewriter/hook"
import type { MatrixxContext } from "../../../src/plugin/tool/context"

const CONFIG = { rtk: { enabled: true } } as MatrixxConfig
const CTX = {} as MatrixxContext

interface ProbeSpy {
  readonly probe: (binary: string) => RtkProbeResult
  readonly calls: () => number
  readonly reads: { capability: number; version: number }
}

/**
 * Fake probe that counts invocations and property reads of the result it
 * returns, so a second probe or a second destructure is observable.
 */
function createProbeSpy(): ProbeSpy {
  const reads = { capability: 0, version: 0 }
  let calls = 0
  const probe = (_binary: string): RtkProbeResult => {
    calls++
    return {
      get capability() {
        reads.capability++
        return "rewrite"
      },
      get version(): string | null {
        reads.version++
        return IN_PROCESS_PINNED_VERSION
      },
    }
  }
  return { probe, calls: () => calls, reads }
}

function inertSpawn(_cmd: string[]): RtkRewriteProcess {
  return {
    exited: Promise.resolve(1),
    stdout: new ReadableStream<Uint8Array>({
      start(c) {
        c.close()
      },
    }),
  }
}

function shellCall(command: string) {
  return {
    input: { tool: "bash", sessionID: "test", callID: "1" },
    output: { args: { command } as Record<string, unknown> },
  }
}

describe("rtk version probe caching", () => {
  test("probes once per hook instance and reads the cached result once", async () => {
    //#given: one hook instance built on a counting probe
    const spy = createProbeSpy()
    const deps: RtkBashRewriterDeps = {
      which: () => "/usr/bin/rtk",
      probe: spy.probe,
      spawn: inertSpawn,
    }
    const hook = createRtkBashRewriterHook(CTX, CONFIG, deps)

    //#when: three shell calls run through the same hook
    for (const command of ["echo a", "echo b", "echo c"]) {
      const call = shellCall(command)
      await hook["tool.execute.before"](call.input, call.output)
    }

    //#then: one probe total, and its { capability, version } result read once
    expect(spy.calls()).toBe(1)
    expect(spy.reads.capability).toBe(1)
    expect(spy.reads.version).toBe(1)
  })

  test("probes once per instance, so two instances probe twice", async () => {
    //#given: two hook instances sharing one counting probe
    const spy = createProbeSpy()
    const deps: RtkBashRewriterDeps = {
      which: () => "/usr/bin/rtk",
      probe: spy.probe,
      spawn: inertSpawn,
    }
    const first = createRtkBashRewriterHook(CTX, CONFIG, deps)
    const second = createRtkBashRewriterHook(CTX, CONFIG, deps)

    //#when: each instance handles one call
    const firstCall = shellCall("echo a")
    await first["tool.execute.before"](firstCall.input, firstCall.output)
    const secondCall = shellCall("echo b")
    await second["tool.execute.before"](secondCall.input, secondCall.output)

    //#then: the cache is per instance, never module-global
    expect(spy.calls()).toBe(2)
    expect(spy.reads.capability).toBe(2)
    expect(spy.reads.version).toBe(2)
  })
})
