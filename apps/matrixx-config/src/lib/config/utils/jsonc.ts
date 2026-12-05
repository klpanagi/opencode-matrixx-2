import {
  type ModificationOptions,
  type ParseError,
  applyEdits,
  modify,
  parse,
  printParseErrorCode,
} from "jsonc-parser";

export interface JsoncParseResult<T> {
  data: T | null;
  errors: Array<{ message: string; offset: number; length: number }>;
}

export function parseJsonc<T = unknown>(content: string): T {
  const errors: ParseError[] = [];
  const result = parse(content, errors, {
    allowTrailingComma: true,
    disallowComments: false,
  }) as T;

  if (errors.length > 0) {
    const messages = errors
      .map((e) => `${printParseErrorCode(e.error)} at offset ${e.offset}`)
      .join(", ");
    throw new SyntaxError(`JSONC parse error: ${messages}`);
  }

  return result;
}

export function parseJsoncSafe<T = unknown>(
  content: string,
): JsoncParseResult<T> {
  const errors: ParseError[] = [];
  const data = parse(content, errors, {
    allowTrailingComma: true,
    disallowComments: false,
  }) as T | null;

  return {
    data: errors.length > 0 ? null : data,
    errors: errors.map((e) => ({
      message: printParseErrorCode(e.error),
      offset: e.offset,
      length: e.length,
    })),
  };
}

const FORMATTING: ModificationOptions["formattingOptions"] = {
  insertSpaces: true,
  tabSize: 2,
  eol: "\n",
};

export function modifyJsonc(
  content: string,
  modifications: Array<{
    path: string[];
    value: unknown;
    op: "set" | "unset";
  }>,
): string {
  let result = content;

  for (const mod of modifications) {
    const edits =
      mod.op === "unset"
        ? modify(result, mod.path, undefined, { formattingOptions: FORMATTING })
        : modify(result, mod.path, mod.value, {
            formattingOptions: FORMATTING,
          });
    result = applyEdits(result, edits);
  }

  return result;
}

export function setJsoncValue(
  content: string,
  path: string[],
  value: unknown,
): string {
  return modifyJsonc(content, [{ path, value, op: "set" }]);
}

export function removeJsoncKey(content: string, path: string[]): string {
  return modifyJsonc(content, [{ path, value: undefined, op: "unset" }]);
}

/** Plain pretty JSON writer — no trailing commas, never corrupts strings. */
export function stringifyJsonc(data: unknown, indent = 2): string {
  return `${JSON.stringify(data, null, indent)}\n`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  )
    return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/**
 * Rewrite `original` so that it carries every top-level value from `next`,
 * touching only keys whose value changed. Nested comments inside a changed
 * subtree are lost, but unrelated comments, ordering and formatting survive.
 */
export function patchJsonc(
  original: string,
  next: Record<string, unknown>,
): string {
  const parsed = parseJsoncSafe<Record<string, unknown>>(original);
  if (!parsed.data || !isPlainObject(parsed.data)) {
    return stringifyJsonc(next);
  }

  const modifications: Array<{
    path: string[];
    value: unknown;
    op: "set" | "unset";
  }> = [];
  const before = parsed.data;

  for (const key of Object.keys(next)) {
    if (next[key] === undefined) {
      if (key in before) {
        modifications.push({ path: [key], value: undefined, op: "unset" });
      }
      continue;
    }
    if (!deepEqual(before[key], next[key])) {
      modifications.push({ path: [key], value: next[key], op: "set" });
    }
  }
  for (const key of Object.keys(before)) {
    if (!(key in next)) {
      modifications.push({ path: [key], value: undefined, op: "unset" });
    }
  }

  if (modifications.length === 0) return original;
  return modifyJsonc(original, modifications);
}
