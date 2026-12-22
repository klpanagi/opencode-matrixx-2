import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import * as fs from "node:fs"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import picomatch from "picomatch"
import {
  createSilentFailureGuardHook,
  FINANCE_PATH_GLOBS,
  SILENT_FAILURE_GUARD_MAX_CONTENT_BYTES,
} from "../../../src/hooks/silent-failure-guard"

type GuardHook = ReturnType<typeof createSilentFailureGuardHook>

const ORIGINAL_LOG_FILE = process.env.MATRIXX_LOG_FILE

function createDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

function writeRepoFile(root: string, relPath: string, content: string): string {
  const fullPath = join(root, relPath)
  mkdirSync(dirname(fullPath), { recursive: true })
  writeFileSync(fullPath, content)
  return fullPath
}

function editOutput(filePath: string) {
  return { title: filePath, output: "ok", metadata: { filePath } }
}

describe("silent-failure-guard filesystem probe counts", () => {
  let tempDir: string
  let logFile: string
  let hook: GuardHook
  const restores: Array<() => void> = []

  beforeEach(() => {
    tempDir = createDir("silent-failure-guard-count-")
    logFile = join(tempDir, "matrixx.log")
    process.env.MATRIXX_LOG_FILE = logFile
    hook = createSilentFailureGuardHook({ directory: tempDir } as never)
  })

  afterEach(() => {
    for (const restore of restores.splice(0)) restore()
    if (ORIGINAL_LOG_FILE === undefined) {
      delete process.env.MATRIXX_LOG_FILE
    } else {
      process.env.MATRIXX_LOG_FILE = ORIGINAL_LOG_FILE
    }
    rmSync(tempDir, { recursive: true, force: true })
  })

  function track(spy: { mockRestore: () => void }): void {
    restores.push(() => spy.mockRestore())
  }

  function readLog(): string {
    try {
      return readFileSync(logFile, "utf8")
    } catch (error) {
      if ((error as { code?: unknown }).code === "ENOENT") return ""
      throw error
    }
  }

  async function runGuard(filePath: string) {
    const output = editOutput(filePath)
    await hook["tool.execute.after"](
      { tool: "edit", sessionID: "ses_count", callID: "call_count" },
      output,
    )
    return output
  }

  test("#given a finance Python file at the size gate #when the guard probes it #then statSync runs once and existsSync zero times", async () => {
    //#given
    const filePath = writeRepoFile(
      tempDir,
      "price_publisher/huge.py",
      "x".repeat(SILENT_FAILURE_GUARD_MAX_CONTENT_BYTES + 1),
    )
    const existsSpy = spyOn(fs, "existsSync")
    const statSpy = spyOn(fs, "statSync")
    track(existsSpy)
    track(statSpy)
    const output = editOutput(filePath)

    //#when
    await hook["tool.execute.after"](
      { tool: "edit", sessionID: "ses_count", callID: "call_count" },
      output,
    )

    //#then
    expect(statSpy).toHaveBeenCalledTimes(1)
    expect(statSpy.mock.calls[0]?.[0]).toBe(filePath)
    expect(existsSpy).toHaveBeenCalledTimes(0)
    expect(output.output).toBe("ok")
  })

  test("#given an oversized finance Python file #when the guard skips it #then the skip is logged with the existing message and size", async () => {
    //#given
    const size = SILENT_FAILURE_GUARD_MAX_CONTENT_BYTES + 1
    const filePath = writeRepoFile(tempDir, "recorder/huge.py", "x".repeat(size))

    //#when
    const output = await runGuard(filePath)

    //#then
    expect(output.output).toBe("ok")
    const log = readLog()
    expect(log).toContain("[silent-failure-guard] Skipping oversized file")
    expect(log).toContain(`"resolvedPath":"${filePath}"`)
    expect(log).toContain(`"size":${size}`)
    expect(log).toContain(`"sessionID":"ses_count"`)
  })

  test("#given a missing finance Python file #when the guard probes it #then one failed statSync returns silently with no throw or failure log", async () => {
    //#given
    const filePath = join(tempDir, "pipeline", "missing.py")
    const existsSpy = spyOn(fs, "existsSync")
    const statSpy = spyOn(fs, "statSync")
    track(existsSpy)
    track(statSpy)
    const output = editOutput(filePath)

    //#when
    await expect(
      hook["tool.execute.after"](
        { tool: "edit", sessionID: "ses_count", callID: "call_count" },
        output,
      ),
    ).resolves.toBeUndefined()

    //#then
    expect(statSpy).toHaveBeenCalledTimes(1)
    expect(existsSpy).toHaveBeenCalledTimes(0)
    expect(output.output).toBe("ok")
    const log = readLog()
    expect(log).not.toContain("Guard failed")
    expect(log).not.toContain("Skipping oversized file")
  })

  test("#given a non-ENOENT stat error #when the guard probes the file #then the error reaches the outer catch and is logged as a guard failure", async () => {
    //#given
    const filePath = writeRepoFile(tempDir, "exchange/feed.py", "x = 1\n")
    const existsSpy = spyOn(fs, "existsSync")
    const statSpy = spyOn(fs, "statSync").mockImplementation(() => {
      throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" })
    })
    track(existsSpy)
    track(statSpy)
    const output = editOutput(filePath)

    //#when
    await expect(
      hook["tool.execute.after"](
        { tool: "edit", sessionID: "ses_count", callID: "call_count" },
        output,
      ),
    ).resolves.toBeUndefined()

    //#then
    expect(statSpy).toHaveBeenCalledTimes(1)
    expect(existsSpy).toHaveBeenCalledTimes(0)
    expect(output.output).toBe("ok")
    const log = readLog()
    expect(log).toContain("[silent-failure-guard] Guard failed while scanning")
    expect(log).toContain("\"code\":\"EACCES\"")
  })

  test("#given matching and non-matching paths #when the guard runs #then its behavior matches picomatch.isMatch with the original globs and options", async () => {
    //#given
    const paths = [
      "price_publisher/feed.py",
      "nested/price_publisher/feed.py",
      "recorder/sink.py",
      "telegram_bot/bot.py",
      "pipeline/run.py",
      "ingest/queue.py",
      "ingest-api/queue.py",
      "exchange-gateway/worker.py",
      ".hidden/price_publisher/feed.py",
      "src/util.py",
      "price_publisher/feed.ts",
      "ingest/readme.md",
    ]

    for (const relPath of paths) {
      const filePath = writeRepoFile(
        tempDir,
        relPath,
        "def run():\n    try:\n        tick()\n    except:\n        pass\n",
      )
      const matchesFinance =
        /\.py$/i.test(filePath) &&
        picomatch.isMatch(filePath, FINANCE_PATH_GLOBS, { dot: true, bash: true })

      //#when
      const output = await runGuard(filePath)

      //#then
      if (matchesFinance) {
        expect(output.output).toContain("silent-failure-guard")
        expect(output.output).toContain("SF001")
      } else {
        expect(output.output).toBe("ok")
      }
    }
  })
})
