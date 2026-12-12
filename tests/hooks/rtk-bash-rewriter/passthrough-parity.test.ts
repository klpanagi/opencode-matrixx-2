import { describe, expect, test } from "bun:test"
import type { MatrixxConfig } from "../../../src/config"
import { IN_PROCESS_PINNED_VERSION, RTK_PASSTHROUGH_COMMANDS, commandHead } from "../../../src/hooks/rtk-bash-rewriter/constants"
import {
  createRtkBashRewriterHook,
  type RtkBashRewriterDeps,
  type RtkRewriteCapability,
  type RtkRewriteProcess,
} from "../../../src/hooks/rtk-bash-rewriter/hook"
import type { MatrixxContext } from "../../../src/plugin/tool/context"

const CONFIG = { rtk: { enabled: true } } as MatrixxConfig
const CTX = {} as MatrixxContext

function emptyStream(): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(c) {
      c.close()
    },
  })
}

function countingSpawn() {
  const commands: string[][] = []
  const spawn = (cmd: string[]): RtkRewriteProcess => {
    commands.push(cmd)
    return { exited: Promise.resolve(1), stdout: emptyStream() }
  }
  return { commands, spawn }
}

async function runCommand(command: string, capability: RtkRewriteCapability = "rewrite") {
  const counted = countingSpawn()
  const deps: RtkBashRewriterDeps = {
    which: () => "/usr/bin/rtk",
    probe: () => ({ capability, version: IN_PROCESS_PINNED_VERSION }),
    spawn: counted.spawn,
  }
  const hook = createRtkBashRewriterHook(CTX, CONFIG, deps)
  const output: { args: Record<string, unknown> } = { args: { command } }
  await hook["tool.execute.before"]({ tool: "bash", sessionID: "parity", callID: "1" }, output)
  return { spawns: counted.commands.length, command: output.args.command }
}

const SAMPLE_COMMANDS = [
  "echo hello",
  "cd /tmp",
  "mkdir -p src/hooks/rtk-bash-rewriter",
  "rm -rf /tmp/parity",
  "cp a b",
  "true",
  "pwd",
  "sed -n 1p a",
]

describe("rtk passthrough parity", () => {
  test.each([...RTK_PASSTHROUGH_COMMANDS])("capability=rewrite never spawns for head '%s'", async (head) => {
    //#given: a command whose head is in rtk's own ignore list
    const command = `${head} --parity sample`

    //#when
    const result = await runCommand(command)

    //#then: the hook short-circuits before any rewrite attempt
    expect(commandHead(command)).toBe(head)
    expect(RTK_PASSTHROUGH_COMMANDS.has(head)).toBe(true)
    expect(result.spawns).toBe(0)
    expect(result.command).toBe(command)
  })

  test.each(SAMPLE_COMMANDS)("capability=rewrite leaves sample '%s' untouched with zero spawns", async (command) => {
    //#given: a realistic invocation of a passthrough class
    expect(RTK_PASSTHROUGH_COMMANDS.has(commandHead(command))).toBe(true)

    //#when
    const result = await runCommand(command)

    //#then
    expect(result.spawns).toBe(0)
    expect(result.command).toBe(command)
  })
})
