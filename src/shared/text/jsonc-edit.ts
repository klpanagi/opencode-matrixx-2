import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { applyEdits, type Edit, modify, type ParseError, parse, printParseErrorCode } from "jsonc-parser"

const FORMATTING_OPTIONS = { insertSpaces: true, tabSize: 2 }

function assertValidJsonc(text: string): void {
  const errors: ParseError[] = []
  parse(text, errors, { allowTrailingComma: true, disallowComments: false })

  if (errors.length > 0) {
    const messages = errors.map((e) => `${printParseErrorCode(e.error)} at offset ${e.offset}`).join(", ")
    throw new SyntaxError(`JSONC parse error: ${messages}`)
  }
}

function readTextOrDefault(filePath: string): string {
  return existsSync(filePath) ? readFileSync(filePath, "utf-8") : "{}"
}

export function modifyJsoncText(text: string, path: (string | number)[], value: unknown): string {
  assertValidJsonc(text)
  const edits: Edit[] = modify(text, path, value, { formattingOptions: FORMATTING_OPTIONS })
  return applyEdits(text, edits)
}

export function setJsoncPath(
  filePath: string,
  path: (string | number)[],
  value: unknown,
): { changed: boolean; content: string } {
  const original = readTextOrDefault(filePath)
  const content = modifyJsoncText(original, path, value)
  return { changed: content !== original, content }
}

export function deleteJsoncPath(filePath: string, path: (string | number)[]): void {
  const original = readTextOrDefault(filePath)
  const content = modifyJsoncText(original, path, undefined)
  if (content !== original) {
    writeFileSync(filePath, content, "utf-8")
  }
}
