import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { lstatSync, mkdtempSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { resolveDocumentPath } from "../../../src/tools/document-to-markdown/path-guard"
import { MAX_INPUT_BYTES } from "../../../src/tools/document-to-markdown/constants"
import { DocumentToolError, type PathGuardDeps } from "../../../src/tools/document-to-markdown/types"

const realDeps: PathGuardDeps = { lstatSync, realpathSync, statSync, resolve }

let sandbox: string
let workspace: string

beforeAll(() => {
  sandbox = mkdtempSync(join(tmpdir(), "matrixx-doc-path-"))
  workspace = join(sandbox, "workspace")
  writeFileSync(join(sandbox, "outside.md"), "outside")
  Bun.spawnSync(["mkdir", "-p", workspace])
  writeFileSync(join(workspace, "notes.md"), "hello world")
})

afterAll(() => {
  Bun.spawnSync(["rm", "-rf", sandbox])
})

function capture(run: () => unknown): DocumentToolError {
  try {
    run()
  } catch (error) {
    if (error instanceof DocumentToolError) return error
    throw error
  }
  throw new Error("expected DocumentToolError")
}

describe("resolveDocumentPath", () => {
  test("resolves a regular file inside the workspace", () => {
    //#given a .md file inside the workspace
    //#when
    const result = resolveDocumentPath("notes.md", workspace, realDeps)
    //#then
    expect(result.realPath).toBe(join(workspace, "notes.md"))
    expect(result.bytes).toBe(Buffer.byteLength("hello world"))
  })

  test("rejects a lexical traversal escaping the root", () => {
    //#given a sibling file outside the workspace
    //#when
    const error = capture(() => resolveDocumentPath("../outside.md", workspace, realDeps))
    //#then
    expect(error.code).toBe("E_OUTSIDE")
    expect(error.message).toContain("resolved path is outside the workspace root")
  })

  test("rejects a symlink to a file outside the workspace via realpath", () => {
    //#given a workspace symlink whose real target is /etc/passwd
    symlinkSync("/etc/passwd", join(workspace, "escape.md"))
    //#when
    const error = capture(() => resolveDocumentPath("escape.md", workspace, realDeps))
    //#then
    expect(error.code).toBe("E_OUTSIDE")
    expect(error.message).toContain("/etc/passwd")
  })

  test("resolves a symlink to a sibling file inside the workspace", () => {
    //#given a workspace symlink whose real target is a workspace file
    symlinkSync(join(workspace, "notes.md"), join(workspace, "alias.md"))
    //#when
    const result = resolveDocumentPath("alias.md", workspace, realDeps)
    //#then
    expect(result.realPath).toBe(join(workspace, "notes.md"))
  })

  test("rejects the workspace root directory itself", () => {
    //#given the root directory passed as the input path
    //#when
    const error = capture(() => resolveDocumentPath(".", workspace, realDeps))
    //#then
    expect(error.code).toBe("E_NOT_REGULAR")
    expect(error.message).toContain("path is not a regular file")
  })

  test("rejects a missing file with a named error", () => {
    //#given an absent path
    //#when
    const error = capture(() => resolveDocumentPath("missing.md", workspace, realDeps))
    //#then
    expect(error.code).toBe("E_NOT_REGULAR")
    expect(error.message).toContain("missing.md")
  })

  test("rejects an unsupported extension", () => {
    //#given a regular file with a non-document extension
    writeFileSync(join(workspace, "payload.exe"), "MZ")
    //#when
    const error = capture(() => resolveDocumentPath("payload.exe", workspace, realDeps))
    //#then
    expect(error.code).toBe("E_UNSUPPORTED_EXT")
    expect(error.message).toContain('unsupported extension ".exe"')
    expect(error.message).toContain(".pdf")
  })

  test("rejects a file above the input byte limit", () => {
    //#given a stat that reports an oversized file
    const oversized: PathGuardDeps = {
      ...realDeps,
      statSync: () => ({ size: MAX_INPUT_BYTES + 1, isFile: () => true }),
    }
    //#when
    const error = capture(() => resolveDocumentPath("notes.md", workspace, oversized))
    //#then
    expect(error.code).toBe("E_TOO_LARGE")
    expect(error.message).toContain(`${MAX_INPUT_BYTES + 1} bytes`)
    expect(error.message).toContain("52428800-byte limit")
  })
})


describe("resolveDocumentPath with extra roots", () => {
  test("accepts a file under an additional configured root", () => {
    //#given an absolute path under a second root
    const extra = join(sandbox, "extras")
    Bun.spawnSync(["mkdir", "-p", extra])
    writeFileSync(join(extra, "report.md"), "extra")

    //#when resolving against both roots
    const result = resolveDocumentPath(join(extra, "report.md"), [workspace, extra], realDeps)

    //#then
    expect(result.realPath).toBe(join(extra, "report.md"))
    expect(result.bytes).toBe(Buffer.byteLength("extra"))
  })

  test("still rejects a file outside every configured root", () => {
    //#given a path under no configured root
    //#when
    const error = capture(() => resolveDocumentPath(join(sandbox, "outside.md"), [workspace], realDeps))

    //#then
    expect(error.code).toBe("E_OUTSIDE")
  })
})
