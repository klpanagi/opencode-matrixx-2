/// <reference types="bun-types" />
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  parseSecurityAuditArgs,
  validateCommandArguments,
} from "../../../src/features/builtin-commands/security-audit-args"

describe("security-audit argument validation", () => {
  let root: string
  let filePath: string
  let dirPath: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "matrixx-security-args-"))
    mkdirSync(join(root, "src"), { recursive: true })
    filePath = join(root, "src", "demo.ts")
    writeFileSync(filePath, "export const x = 1\n")
    dirPath = join(root, "src")
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  test("accepts a valid file scope with an existing target", () => {
    //#given a file scope targeting an existing file
    //#when parsed
    const result = parseSecurityAuditArgs("--scope=file --target=src/demo.ts", root)
    //#then it succeeds with the normalized scope and target
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.scope).toBe("file")
      expect(result.value.target).toBe("src/demo.ts")
    }
  })

  test("defaults to file scope when --scope is omitted", () => {
    //#given only a target
    //#when parsed
    const result = parseSecurityAuditArgs("--target=src/demo.ts", root)
    //#then the default scope is file
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.value.scope).toBe("file")
  })

  test("rejects an invalid scope with the documented error", () => {
    //#given an unsupported scope value
    //#when validated
    const result = parseSecurityAuditArgs("--scope=bogus --target=src/demo.ts", root)
    //#then it fails with the documented message
    expect(result).toEqual({
      ok: false,
      error: "error: invalid --scope 'bogus' (expected file|module|project)",
    })
  })

  test("rejects file scope when the target is missing", () => {
    //#given a file scope without a target
    //#when validated
    const result = parseSecurityAuditArgs("--scope=file", root)
    //#then it errors requiring a target
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("--target")
  })

  test("rejects a file target that does not exist", () => {
    //#given a target path that is absent
    //#when validated
    const result = parseSecurityAuditArgs("--scope=file --target=src/missing.ts", root)
    //#then it errors as unresolvable
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("target")
  })

  test("rejects a file scope pointing at a directory", () => {
    //#given a directory as a file target
    //#when validated
    const result = parseSecurityAuditArgs("--scope=file --target=src", root)
    //#then it reports the target is not a file
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("not a file")
  })

  test("accepts module scope on an existing directory and rejects a file", () => {
    //#given module scope with a directory and with a file
    //#when validated
    const ok = parseSecurityAuditArgs("--scope=module --target=src", root)
    const bad = parseSecurityAuditArgs("--scope=module --target=src/demo.ts", root)
    //#then only the directory target succeeds
    expect(ok.ok).toBe(true)
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error).toContain("not a directory")
  })

  test("accepts project scope without a target and --full", () => {
    //#given project scope flags
    //#when parsed
    const result = parseSecurityAuditArgs("--scope=project --full", root)
    //#then project scope succeeds and full is true
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.scope).toBe("project")
      expect(result.value.full).toBe(true)
    }
  })

  test("parses --budget and rejects a non-positive value", () => {
    //#given a valid and an invalid budget
    //#when parsed
    const ok = parseSecurityAuditArgs("--scope=project --budget=3", root)
    const bad = parseSecurityAuditArgs("--scope=project --budget=0", root)
    //#then only the positive integer is accepted
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(ok.value.budget).toBe(3)
    expect(bad.ok).toBe(false)
  })

  test("only validates the security-audit command", () => {
    //#given another command with arbitrary flags
    //#when validated
    const error = validateCommandArguments("task-list", "--scope=bogus", root)
    //#then the validator declines to constrain it
    expect(error).toBeNull()
  })

  test("returns the error string for security-audit and null when valid", () => {
    //#given invalid and valid security-audit args
    //#when validated through the command entry
    const invalid = validateCommandArguments("security-audit", "--scope=bogus --target=x", root)
    const valid = validateCommandArguments("security-audit", "--scope=file --target=src/demo.ts", root)
    //#then the error string is returned only for the invalid args
    expect(invalid).toBe("error: invalid --scope 'bogus' (expected file|module|project)")
    expect(valid).toBeNull()
  })
})
