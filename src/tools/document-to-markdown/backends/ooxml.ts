import { readZipDirectory, readZipEntry, type ZipEntry } from "../zip-directory"

const decoder = new TextDecoder()
const TAG_OR_TEXT = /<[^>]*>|[^<]+/g
const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
}

function safeCodePoint(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) {
    return ""
  }
  try {
    return String.fromCodePoint(code)
  } catch {
    return ""
  }
}

export function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      return safeCodePoint(Number.parseInt(body.slice(2), 16))
    }
    if (body.startsWith("#")) {
      return safeCodePoint(Number.parseInt(body.slice(1), 10))
    }
    return NAMED_ENTITIES[body] ?? match
  })
}

function tokenize(xml: string): string[] {
  return xml.match(TAG_OR_TEXT) ?? []
}

function tagName(token: string): string {
  const stripped = token.startsWith("</") ? token.slice(2) : token.slice(1)
  return stripped.split(/[\s/>]/, 1)[0] ?? ""
}

function isClosing(token: string): boolean {
  return token.startsWith("</")
}

function isSelfClosing(token: string): boolean {
  return token.endsWith("/>")
}

function normalizeBlocks(blocks: string[]): string {
  if (blocks.length === 0) {
    return ""
  }
  const joined = blocks
    .join("\n\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .replace(/\n+$/, "")
  return joined.length > 0 ? `${joined}\n` : ""
}

function normalizeParagraphs(value: string): string {
  const collapsed = value
    .replace(/\n{4,}/g, "\n\n\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "")
  return collapsed.length > 0 ? `${collapsed}\n` : ""
}

function findEntry(entries: ZipEntry[], name: string): ZipEntry | undefined {
  return entries.find((entry) => entry.name === name)
}

function readPart(buffer: Uint8Array, entries: ZipEntry[], name: string): string | undefined {
  const entry = findEntry(entries, name)
  if (!entry) {
    return undefined
  }
  return decoder.decode(readZipEntry(buffer, entry))
}

export function docxToText(buffer: Uint8Array): string {
  const entries = readZipDirectory(buffer)
  const xml = readPart(buffer, entries, "word/document.xml")
  if (xml === undefined) {
    return ""
  }

  let output = ""
  let inText = false
  for (const token of tokenize(xml)) {
    if (!token.startsWith("<")) {
      if (inText) {
        output += decodeXmlEntities(token)
      }
      continue
    }
    const name = tagName(token)
    const closing = isClosing(token)
    const selfClosing = isSelfClosing(token)
    if (name === "w:p") {
      if (closing) {
        output += "\n"
      } else if (output.length > 0 && !output.endsWith("\n")) {
        output += "\n"
      }
    } else if (name === "w:t") {
      inText = !closing && !selfClosing
    } else if (name === "w:tab" && selfClosing) {
      output += "\t"
    } else if (name === "w:br" && selfClosing) {
      output += "\n"
    }
  }

  return normalizeParagraphs(output)
}

function extractParagraphs(xml: string, paragraphTag: string, textTag: string): string[] {
  const lines: string[] = []
  let current = ""
  let inText = false
  for (const token of tokenize(xml)) {
    if (!token.startsWith("<")) {
      if (inText) {
        current += decodeXmlEntities(token)
      }
      continue
    }
    const name = tagName(token)
    const closing = isClosing(token)
    const selfClosing = isSelfClosing(token)
    if (name === paragraphTag) {
      if (closing) {
        lines.push(current)
        current = ""
      } else if (selfClosing) {
        lines.push("")
      }
    } else if (name === textTag) {
      inText = !closing && !selfClosing
    } else if (name === "a:br" && selfClosing) {
      current += "\n"
    }
  }
  if (current.length > 0) {
    lines.push(current)
  }
  return lines
}

export function pptxToText(buffer: Uint8Array): string {
  const entries = readZipDirectory(buffer)
  const slides = entries
    .map((entry) => ({ entry, match: /^ppt\/slides\/slide(\d+)\.xml$/.exec(entry.name) }))
    .filter((candidate): candidate is { entry: ZipEntry; match: RegExpExecArray } =>
      candidate.match !== null,
    )
    .map(({ entry, match }) => ({ entry, number: Number.parseInt(match[1] ?? "0", 10) }))
    .sort((left, right) => left.number - right.number)

  const blocks = slides.map(({ entry, number }) => {
    const xml = decoder.decode(readZipEntry(buffer, entry))
    const lines = extractParagraphs(xml, "a:p", "a:t")
    return `## Slide ${number}\n${lines.join("\n")}`
  })

  return normalizeBlocks(blocks)
}

function parseSharedStrings(xml: string): string[] {
  const values: string[] = []
  let current = ""
  let inText = false
  for (const token of tokenize(xml)) {
    if (!token.startsWith("<")) {
      if (inText) {
        current += decodeXmlEntities(token)
      }
      continue
    }
    const name = tagName(token)
    const closing = isClosing(token)
    const selfClosing = isSelfClosing(token)
    if (name === "si") {
      if (closing) {
        values.push(current)
        current = ""
        inText = false
      } else if (selfClosing) {
        values.push("")
      }
    } else if (name === "t") {
      inText = !closing && !selfClosing
    }
  }
  return values
}

// Extra code points matched by JS `\s` outside ASCII and the U+2000-U+200A range.
const EXTRA_REGEX_WHITESPACE = new Set([
  0x00a0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff,
])

function isRegexWhitespace(code: number): boolean {
  return (
    (code >= 0x09 && code <= 0x0d) ||
    code === 0x20 ||
    (code >= 0x2000 && code <= 0x200a) ||
    EXTRA_REGEX_WHITESPACE.has(code)
  )
}

// Linear scan equivalent to `\s${name}="([^"]*)"` without per-call RegExp compilation.
export function attribute(token: string, name: string): string | undefined {
  const marker = `${name}="`
  let searchFrom = 0
  while (searchFrom < token.length) {
    const markerIndex = token.indexOf(marker, searchFrom)
    if (markerIndex === -1) {
      return undefined
    }
    if (markerIndex > 0 && isRegexWhitespace(token.charCodeAt(markerIndex - 1))) {
      const valueStart = markerIndex + marker.length
      const valueEnd = token.indexOf('"', valueStart)
      return valueEnd === -1 ? undefined : token.slice(valueStart, valueEnd)
    }
    searchFrom = markerIndex + 1
  }
  return undefined
}

function resolveCell(
  cellType: string | undefined,
  valueText: string,
  inlineText: string,
  sharedStrings: string[],
): string {
  if (cellType === "s") {
    const index = Number.parseInt(valueText, 10)
    return Number.isInteger(index) ? (sharedStrings[index] ?? "") : ""
  }
  if (cellType === "inlineStr") {
    return inlineText
  }
  return valueText.length > 0 ? valueText : inlineText
}

function parseSheetRows(xml: string, sharedStrings: string[]): string[] {
  const rows: string[] = []
  let cells: string[] = []
  let cellType: string | undefined
  let valueText = ""
  let inlineText = ""
  let inValue = false
  let inInline = false

  for (const token of tokenize(xml)) {
    if (!token.startsWith("<")) {
      if (inValue) {
        valueText += decodeXmlEntities(token)
      }
      if (inInline) {
        inlineText += decodeXmlEntities(token)
      }
      continue
    }
    const name = tagName(token)
    const closing = isClosing(token)
    const selfClosing = isSelfClosing(token)
    if (name === "row") {
      if (closing) {
        rows.push(cells.join("\t"))
        cells = []
      } else if (selfClosing) {
        rows.push("")
      }
    } else if (name === "c") {
      if (closing) {
        cells.push(resolveCell(cellType, valueText, inlineText, sharedStrings))
        cellType = undefined
        valueText = ""
        inlineText = ""
        inValue = false
        inInline = false
      } else if (selfClosing) {
        cells.push("")
      } else {
        cellType = attribute(token, "t")
        valueText = ""
        inlineText = ""
      }
    } else if (name === "v") {
      inValue = !closing && !selfClosing
    } else if (name === "is") {
      inInline = !closing && !selfClosing
    }
  }
  return rows
}

export function xlsxToText(buffer: Uint8Array): string {
  const entries = readZipDirectory(buffer)
  const sharedSource = readPart(buffer, entries, "xl/sharedStrings.xml")
  const sharedStrings = sharedSource === undefined ? [] : parseSharedStrings(sharedSource)

  const sheets = entries
    .map((entry) => ({ entry, match: /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(entry.name) }))
    .filter((candidate): candidate is { entry: ZipEntry; match: RegExpExecArray } =>
      candidate.match !== null,
    )
    .map(({ entry, match }) => ({ entry, number: Number.parseInt(match[1] ?? "0", 10) }))
    .sort((left, right) => left.number - right.number)

  const blocks = sheets.map(({ entry, number }) => {
    const xml = decoder.decode(readZipEntry(buffer, entry))
    const rows = parseSheetRows(xml, sharedStrings)
    return `## Sheet ${number}\n${rows.join("\n")}`
  })

  return normalizeBlocks(blocks)
}
