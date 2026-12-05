import { describe, expect, test } from "bun:test";
import {
  parseJsoncSafe,
  patchJsonc,
  stringifyJsonc,
} from "../src/lib/config/utils/jsonc";

describe("jsonc utils", () => {
  test("parses JSONC with comments and trailing commas", () => {
    const parsed = parseJsoncSafe<{ a: number }>(
      `{\n  // keep me\n  "a": 1,\n}\n`,
    );
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.data?.a).toBe(1);
  });

  test("preserves comments when a sibling key changes", () => {
    const original = `{\n  // comment for a\n  "a": 1,\n  "b": 2\n}\n`;
    const next = patchJsonc(original, { a: 1, b: 3 });
    expect(next).toContain("// comment for a");
    expect(next).toContain('"b": 3');
  });

  test("serializes plain JSON without trailing commas", () => {
    const out = stringifyJsonc({ a: [1, 2], b: { c: true } });
    expect(out).not.toContain(",]");
    expect(out).not.toContain(",}");
    expect(JSON.parse(out)).toEqual({ a: [1, 2], b: { c: true } });
  });
});
