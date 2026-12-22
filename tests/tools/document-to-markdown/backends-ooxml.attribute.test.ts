/// <reference types="bun-types" />
import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { attribute } from "../../../src/tools/document-to-markdown/backends/ooxml"

const OOXML_SOURCE_PATH = join(
  import.meta.dir,
  "../../../src/tools/document-to-markdown/backends/ooxml.ts",
)
const INTERNAL_ATTRIBUTE_NAMES = ["t"] as const

function legacyAttribute(token: string, name: string): string | undefined {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(token)
  return match?.[1]
}

function attributeSource(): string {
  const source = readFileSync(OOXML_SOURCE_PATH, "utf8")
  const start = source.indexOf("export function attribute(")
  const end = source.indexOf("\n}", start)
  if (start < 0 || end < 0) {
    throw new Error("attribute() source not found in ooxml.ts")
  }
  return source.slice(start, end + 2)
}

interface AttributeCase {
  readonly label: string
  readonly token: string
  readonly expected: string | undefined
}

function casesForName(name: string): AttributeCase[] {
  return [
    { label: "leading space", token: ` ${name}="s"`, expected: "s" },
    { label: "no leading whitespace", token: `${name}="s"`, expected: undefined },
    { label: "tab before name", token: `\t${name}="s"`, expected: "s" },
    { label: "newline before name", token: `\n${name}="s"`, expected: "s" },
    {
      label: "multiple attributes",
      token: `<c r="A1" ${name}="s" s="1">`,
      expected: "s",
    },
    { label: "missing attribute", token: '<c r="A1" s="1">', expected: undefined },
    { label: "empty value", token: ` ${name}=""`, expected: "" },
    {
      label: "quote-terminated value",
      token: ` ${name}="inlineStr" r="A1"`,
      expected: "inlineStr",
    },
    {
      label: "quote ends value before trailing text",
      token: ` ${name}="s"tail`,
      expected: "s",
    },
    {
      label: "first matching attribute wins",
      token: ` ${name}="s" ${name}="inlineStr"`,
      expected: "s",
    },
    { label: "value containing spaces", token: ` ${name}="a b"`, expected: "a b" },
    {
      label: "candidate inside another attribute value still matches",
      token: ` title="x ${name}="y" ${name}="z"`,
      expected: "y",
    },
    {
      label: "marker at token start is skipped for a later match",
      token: `${name}="x" ${name}="y"`,
      expected: "y",
    },
    {
      label: "non-whitespace prefix is not a match",
      token: `x${name}="a"`,
      expected: undefined,
    },
    {
      label: "miss then later whitespace match",
      token: `x${name}="a" ${name}="b"`,
      expected: "b",
    },
    { label: "unterminated value", token: ` ${name}="s`, expected: undefined },
  ]
}

const REGEX_WHITESPACE_CHARS: ReadonlyArray<{ readonly label: string; readonly char: string }> = [
  { label: "TAB", char: "\t" },
  { label: "LF", char: "\n" },
  { label: "VT", char: "\u000b" },
  { label: "FF", char: "\u000c" },
  { label: "CR", char: "\r" },
  { label: "SPACE", char: " " },
  { label: "NBSP", char: "\u00a0" },
  { label: "OGHAM SPACE MARK", char: "\u1680" },
  ...Array.from({ length: 0x0b }, (_, offset) => ({
    label: `U+${(0x2000 + offset).toString(16).toUpperCase()}`,
    char: String.fromCharCode(0x2000 + offset),
  })),
  { label: "LS", char: "\u2028" },
  { label: "PS", char: "\u2029" },
  { label: "NNBSP", char: "\u202f" },
  { label: "MMSP", char: "\u205f" },
  { label: "IDEOGRAPHIC SPACE", char: "\u3000" },
  { label: "BOM", char: "\ufeff" },
]

const NON_WHITESPACE_CHARS: ReadonlyArray<{ readonly label: string; readonly char: string }> = [
  { label: "NEL", char: "\u0085" },
  { label: "MVS", char: "\u180e" },
  { label: "ZWSP", char: "\u200b" },
  { label: "ZWNJ", char: "\u200c" },
]

describe("ooxml attribute() parity (T11)", () => {
  for (const name of INTERNAL_ATTRIBUTE_NAMES) {
    test(`matches legacy RegExp semantics for internal name "${name}"`, () => {
      for (const testCase of casesForName(name)) {
        const legacy = legacyAttribute(testCase.token, name)
        expect(legacy, `${testCase.label}: legacy expectation`).toBe(testCase.expected)
        expect(attribute(testCase.token, name), testCase.label).toBe(legacy)
      }
    })
  }

  test("matches legacy RegExp whitespace membership for internal name t", () => {
    const name = INTERNAL_ATTRIBUTE_NAMES[0]
    for (const { label, char } of REGEX_WHITESPACE_CHARS) {
      const token = `${char}${name}="s"`
      expect(legacyAttribute(token, name), `${label} legacy`).toBe("s")
      expect(attribute(token, name), label).toBe("s")
    }
    for (const { label, char } of NON_WHITESPACE_CHARS) {
      const token = `${char}${name}="s"`
      expect(legacyAttribute(token, name), `${label} legacy`).toBeUndefined()
      expect(attribute(token, name), label).toBeUndefined()
    }
  })

  test("attribute() constructs no RegExp per call", () => {
    const source = attributeSource()
    expect(source).not.toContain("RegExp")
    expect(source).not.toMatch(/new\s+RegExp/)
    expect(attribute.toString()).not.toContain("RegExp")
  })

  test("call sites use exactly the discovered internal name set", () => {
    const source = readFileSync(OOXML_SOURCE_PATH, "utf8")
    const names = [...source.matchAll(/\battribute\([^,\n]+,\s*"([^"]+)"\)/g)].map(
      (match) => match[1],
    )
    expect(names).toEqual([...INTERNAL_ATTRIBUTE_NAMES])
  })
})
